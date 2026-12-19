use crate::{bundles,distribution::checksum,games::{self,Game},library::{regular,safe_path},safe_name,transfer,vault,Res};
use ring::{digest,rand::SystemRandom,signature::{self,Ed25519KeyPair,KeyPair}};
use serde::{Deserialize,Serialize};
use serde_json::{json,Value};
use std::{collections::BTreeMap,fs,io::{Read,Write},path::{Path,PathBuf}};
use tauri::{AppHandle,Emitter,Manager};
use zip::{write::SimpleFileOptions,ZipWriter};

#[derive(Deserialize)]
pub struct Options{
    name:String,author:String,notes:String,mods:Vec<String>,configs:bool,game:bool,launcher:bool,sign:bool
}
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest{
    schema:u8,name:String,author:String,notes:String,loader:String,build:String,mods:Vec<String>,
    configs:bool,game:bool,launcher:bool,files:BTreeMap<String,String>,signer:String,
}
const MANIFEST:&str="cu-pack.json";
const MAX_MANIFEST:u64=6<<20;
const MAX_FILES:usize=19990;
pub struct Pending{path:PathBuf,token:String}
pub fn runtime(game:&Game)->Vec<&'static str>{
    let mut paths=vec!["CasualtiesUnknown.exe","UnityPlayer.dll","CasualtiesUnknown_Data","MonoBleedingEdge","UnityCrashHandler64.exe","GameAssembly.dll","opus.dll"];
    match game.loader.as_str(){
        "BepInEx"=>paths.extend(["BepInEx/core","doorstop_config.ini",".doorstop_version","winhttp.dll"]),
        "CML"=>paths.extend(["CML/welcome.html","CML/avatar.jpg"]),
        _=>{}
    }
    paths
}
fn keypair(path:&Path)->Res<Ed25519KeyPair>{
    if !path.try_exists()?{
        let parent=path.parent().ok_or("无法保存签名身份。")?;
        fs::create_dir_all(parent)?;
        let pair=Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).map_err(|_|"无法生成整合包签名。")?;
        let mut tmp=tempfile::NamedTempFile::new_in(parent)?;
        tmp.write_all(&vault::transform(pair.as_ref(),true)?)?;
        tmp.persist_noclobber(path)?;
    }
    let bytes=vault::transform(&fs::read(path)?,false)?;
    Ed25519KeyPair::from_pkcs8(&bytes).map_err(|_|"无法读取本机整合包签名身份。".into())
}
fn sha(data:&[u8])->String{hex::encode(digest::digest(&digest::SHA256,data).as_ref())}
struct ExportPlan {
    files: BTreeMap<String, (PathBuf, u64)>,
    total: u64,
}
impl ExportPlan {
    fn add(&mut self,path:&Path,rel:&str,depth:usize,config:bool)->Res<()>{
        let base=path.file_name().and_then(|s|s.to_str()).ok_or("存在无效文件名。")?;
        if depth==0||!regular(path)||!safe_name(base){return Err("整合包包含无效路径或链接。".into())}
        let low=base.to_lowercase();
        if ["private","logs","cache","archive-cache","custommusic",".git","server.txt",".env","save","saves"].contains(&low.as_str())
           || low.starts_with(".cu-") || low.starts_with(".env.") || [".log",".sv",".dpapi",".pem",".key",".pfx",".cu-bak",".bak",".windows"].iter().any(|s|low.ends_with(s)){return Ok(())}
        if path.is_dir(){
            for entry in fs::read_dir(path)?{
                let e=entry?;
                self.add(&e.path(),&format!("{rel}/{}",e.file_name().to_string_lossy()),depth-1,config)?;
            }
            return Ok(())
        }
        if config && ![".ini",".cfg",".json",".conf",".toml",".yaml",".yml"].iter().any(|s|low.ends_with(s)){return Ok(())}
        if self.files.len()>=MAX_FILES||self.files.contains_key(rel){return Err("整合包文件过多或重复。".into())}
        let size=path.metadata()?.len();
        self.total=self.total.checked_add(size).filter(|n| *n <= (5u64<<30)-MAX_MANIFEST)
            .ok_or("整合包解压后不能超过 5 GB。")?;
        self.files.insert(rel.to_string(), (path.to_owned(), size));
        Ok(())
    }
    fn compress(self, root: &Path, zip: &mut ZipWriter<fs::File>, progress: &mut impl FnMut(&str,u64,u64)) -> Res<BTreeMap<String,String>> {
        let mut result = BTreeMap::new();
        let mut done = 0;
        let mut last = std::time::Instant::now();
        let count = self.files.len();
        progress("正在压缩文件",0,self.total);
        for (i,(rel,(path,size))) in self.files.into_iter().enumerate() {
        if path.starts_with(root) { safe_path(root,&path)?; }
        if !regular(&path) {return Err("导出期间文件发生变化。".into())}
        let mut file=fs::File::open(&path)?;
        if file.metadata()?.len()!=size {return Err("导出期间文件发生变化。".into())}
        zip.start_file(&rel,SimpleFileOptions::default().large_file(size>=u32::MAX as u64).compression_level(Some(2)))?;
        let mut hash=digest::Context::new(&digest::SHA256);
        let mut buffer=[0u8;65536];
        let mut bytes=0u64;
        loop{
            let n=file.read(&mut buffer)?;
            if n==0{break}
            bytes+=n as u64;
            if bytes>size{return Err("导出期间文件发生变化。".into())}
            hash.update(&buffer[..n]);zip.write_all(&buffer[..n])?;
            done+=n as u64;
            if last.elapsed().as_millis()>=85 || done==self.total {
                progress(&format!("正在压缩 · 第 {} / {count} 个文件", i+1),done,self.total);
                last=std::time::Instant::now();
            }
        }
        if bytes!=size{return Err("导出期间文件发生变化。".into())}
        result.insert(rel,hex::encode(hash.finish().as_ref()));
        }
        Ok(result)
    }
}
fn export_to(game:&Game,dest:&Path,o:&Options,signer:Option<&Ed25519KeyPair>,launcher:Option<&Path>,mut progress:impl FnMut(&str,u64,u64))->Res<()>{
    let root=game.root()?;
    if !safe_name(&o.name)||o.name.len()>120||o.author.chars().count()>60||o.notes.chars().count()>2000{return Err("请检查整合包名称、作者和说明。".into())}
    if game.loader=="冲突"||(!o.game && o.mods.is_empty())||o.mods.len()>2000{return Err("请检查加载器，选择模组或包含游戏本体。".into())}
    if o.sign!=signer.is_some()||o.launcher!=launcher.is_some(){return Err("整合包选项不完整。".into())}
    let parent=dest.parent().ok_or("无效保存路径。")?;
    if parent.canonicalize()?.starts_with(root.canonicalize()?)||dest.try_exists()?{return Err("请在游戏目录以外选择新文件名。".into())}
    let tmp=tempfile::NamedTempFile::new_in(parent)?;
    progress("正在统计文件大小",0,0);
    let mut w=ExportPlan{files:BTreeMap::new(),total:0};
    if o.game{
        if !games::is_game(root){return Err("当前游戏文件不完整。".into())}
        for part in runtime(game){
            let path=root.join(part);
            safe_path(root,&path)?;
            if path.try_exists()?{w.add(&path,&format!("Game/{part}"),26,false)?}
        }
    }
    for name in &o.mods{
        if !safe_name(name)||!game.mods.iter().any(|m|m.enabled&&m.name==*name){return Err("模组已变更，请重新选择。".into())}
        let plugins=game.plugins()?;
        let path=plugins.join(name);
        safe_path(root,&path)?;
        let prefix=if !o.game{"mods"}else if game.loader=="CML"{"Game/Mods"}else{"Game/BepInEx/plugins"};
        let before=w.files.len();
        w.add(&path,&format!("{prefix}/{name}"),20,false)?;
        if w.files.len()==before{return Err(format!("模组 {name} 没有可导出的文件。").into())}
        if game.loader=="BepInEx" && name.eq_ignore_ascii_case("Together"){
            let patch="BepInEx/patchers/CT_AutoUpdateApplier.dll";
            let path=root.join(patch);safe_path(root,&path)?;
            if path.is_file(){w.add(&path,&format!("{}/{patch}",if o.game{"Game"}else{"extras"}),1,false)?}
        }
    }
    if o.configs && !game.loader.is_empty(){
        for part in bundles::config_dirs(game){
            let dir=root.join(part);safe_path(root,&dir)?;
            if dir.is_dir(){w.add(&dir,&format!("{}/{part}",if o.game{"Game"}else{"config"}),14,true)?}
        }
        if o.game&&game.loader=="CML"{
            let p=root.join("CML/config.json");safe_path(root,&p)?;
            if p.is_file(){w.add(&p,"Game/CML/config.json",1,true)?}
        }
    }
    if let Some(exe)=launcher{
        let dir=exe.parent().ok_or("未知启动器位置。")?;
        w.add(exe,"未知伤亡启动器.exe",1,false)?;
        for n in ["WebView2Loader.dll","使用说明.md","QuickJS-LICENSE.txt","Silkscreen-OFL.txt","OpenCC-LICENSE.txt"]{
            let p=dir.join(n);
            if p.is_file(){w.add(&p,n,1,false)?}
            else if n=="WebView2Loader.dll"{return Err("缺少 WebView2Loader.dll。".into())}
        }
    }
    let total=w.total;
    let mut zip=ZipWriter::new(tmp.reopen()?);
    let files=w.compress(root,&mut zip,&mut progress)?;
    progress(if o.sign {"正在签名并保存"} else {"正在写入校验清单"},total,total);
    let manifest=Manifest{schema:2,name:o.name.clone(),author:o.author.clone(),notes:o.notes.clone(),mods:o.mods.clone(),
        game:o.game,launcher:o.launcher,configs:o.configs,build:game.build.clone(),loader:game.loader.clone(),files,
        signer:signer.map(|k|hex::encode(k.public_key().as_ref())).unwrap_or_default()};
    let payload=serde_json::to_vec(&manifest)?;
    let sig=signer.map(|k|hex::encode(k.sign(&payload).as_ref())).unwrap_or_default();
    let data=serde_json::to_vec(&json!({"payload":String::from_utf8(payload)?,"signature":sig}))?;
    if data.len() as u64>MAX_MANIFEST{return Err("整合包清单过大。".into())}
    zip.start_file(MANIFEST,SimpleFileOptions::default())?;
    zip.write_all(&data)?;
    zip.finish()?.sync_all()?;
    tmp.persist_noclobber(dest)?;
    progress("导出完成",total,total);
    Ok(())
}
pub fn export(app:&AppHandle,game:&Game,o:Options)->Res<bool>{
    games::check_stopped()?;
    let Some(path)=rfd::FileDialog::new().set_title("导出整合包").add_filter("ZIP",&["zip"]).set_file_name(format!("{}.zip",o.name)).save_file() else{return Ok(false)};
    let key=if o.sign{Some(keypair(&app.path().app_local_data_dir()?.join("pack-signing.dpapi"))?)}else{None};
    let launcher=if o.launcher{
        let exe=std::env::current_exe()?;
        let exe=if exe.file_name().is_some_and(|s|s=="CU-Dev.exe"){
            exe.parent().and_then(Path::parent).ok_or("请使用独立版导出启动器。")?.join("未知伤亡启动器/未知伤亡启动器.exe")
        }else{exe};
        if !exe.is_file(){return Err("未找到可分发的独立版启动器。".into())}
        Some(exe)
    }else{None};
    export_to(game,&path,&o,key.as_ref(),launcher.as_deref(),|label,done,total|{
        let _=app.emit("transfer",json!({"label":label,"done":done,"total":total,"pack":true,"finished":label=="导出完成"}));
    })?;
    Ok(true)
}
fn parse(bytes:&[u8])->Res<(Value,Option<Manifest>)>{
    if bytes.len() as u64>MAX_MANIFEST{return Err("整合包清单过大。".into())}
    let envelope:Value=serde_json::from_slice(bytes)?;
    if envelope["schema"]==1 && envelope.get("payload").is_none(){
        return Ok((json!({"name":"旧版整合包","loader":envelope["loader"],"count":envelope["mods"].as_array().map_or(0,Vec::len),"game":false,"legacy":true}),None))
    }
    let payload=envelope["payload"].as_str().ok_or("缺少整合包清单。")?;
    let m:Manifest=serde_json::from_str(payload)?;
    if m.schema!=2||!safe_name(&m.name)||m.name.len()>120||m.files.is_empty()||m.files.len()>MAX_FILES||m.mods.len()>2000||!matches!(m.loader.as_str(),""|"CML"|"BepInEx"){return Err("整合包清单无效。".into())}
    let sig=envelope["signature"].as_str().ok_or("缺少签名字段。")?;
    let fingerprint=if !m.signer.is_empty()||!sig.is_empty(){
        let public=hex::decode(&m.signer)?;
        signature::UnparsedPublicKey::new(&signature::ED25519,&public).verify(payload.as_bytes(),&hex::decode(sig)?).map_err(|_|"整合包签名无效，已取消导入。")?;
        sha(&public)
    }else{String::new()};
    let summary=json!({"name":m.name,"author":m.author,"notes":m.notes,"loader":m.loader,"count":m.mods.len(),
        "game":m.game,"launcher":m.launcher,"configs":m.configs,"fingerprint":fingerprint,"build":m.build});
    Ok((summary,Some(m)))
}
fn inspect(src:&Path)->Res<(Value,Pending)>{
    let mut archive=zip::ZipArchive::new(fs::File::open(src)?)?;
    let mut bytes=vec![];
    archive.by_name(MANIFEST).map_err(|_|"这不是 CU 整合包，请使用游戏 ZIP 导入。")?.take(MAX_MANIFEST+1).read_to_end(&mut bytes)?;
    let (mut summary,_)=parse(&bytes)?;
    let token=sha(&bytes);
    summary["token"]=json!(token);
    Ok((summary,Pending{path:src.to_owned(),token}))
}
pub fn open(app:&AppHandle)->Res<Option<Value>>{
    let Some(path)=rfd::FileDialog::new().set_title("选择 CU 整合包").add_filter("ZIP",&["zip"]).pick_file() else{return Ok(None)};
    let (summary,pending)=inspect(&path)?;
    *app.state::<crate::State>().pending.lock().map_err(|_|"读取整合包失败。")?=Some(pending);
    Ok(Some(summary))
}
fn verify(dir:&Path,token:&str)->Res<Option<Manifest>>{
    let bytes=crate::library::read(&dir.join(MANIFEST),MAX_MANIFEST)?;
    if sha(bytes.as_bytes())!=token{return Err("整合包在确认后发生变化。".into())}
    let Some(m)=parse(bytes.as_bytes())?.1 else{return Ok(None)};
    let mut stack=vec![dir.to_owned()];
    let mut checked=0;
    while let Some(base)=stack.pop(){
        for entry in fs::read_dir(base)?{
            let p=entry?.path();
            if !regular(&p){return Err("整合包包含链接。".into())}
            if p.is_dir(){stack.push(p);continue}
            let rel=p.strip_prefix(dir)?.to_string_lossy().replace('\\',"/");
            if rel==MANIFEST{continue}
            let expected=m.files.get(&rel).ok_or("整合包存在未列入清单的文件。")?;
            if checksum(&p)?!=*expected{return Err(format!("文件校验失败：{rel}").into())}
            checked+=1;
        }
    }
    if checked!=m.files.len(){return Err("整合包缺少清单中的文件。".into())}
    if m.launcher && (!dir.join("未知伤亡启动器.exe").is_file()||!dir.join("WebView2Loader.dll").is_file()){return Err("启动器文件不完整。".into())}
    if m.game{
        let root=dir.join("Game");
        if !games::is_game(&root){return Err("游戏本体不完整。".into())}
        let mut game=Game{id:"check".into(),name:String::new(),path:Some(root),build:String::new(),loader:String::new(),progress:None,mods:vec![]};
        games::inspect(&mut game);
        if game.loader!=m.loader || m.mods.iter().any(|name|!game.mods.iter().any(|f|f.name==*name&&f.enabled)){return Err("游戏加载器或模组与清单不符。".into())}
    }
    Ok(Some(m))
}
pub fn import(app:&AppHandle,id:&str,token:&str,configs:bool)->Res<Option<String>>{
    games::check_stopped()?;
    let pending=app.state::<crate::State>().pending.lock().map_err(|_|"整合包已过期。")?.take().ok_or("请重新选择整合包。")?;
    if pending.token!=token{return Err("请选择刚刚检查过的整合包。".into())}
    let (summary,check)=inspect(&pending.path)?;
    if check.token!=token{return Err("整合包已变化，请重新选择。".into())}
    if summary["game"]==true{
        let Some(parent)=rfd::FileDialog::new().set_title("选择整合包的安装位置").pick_folder() else{return Ok(None)};
        let target=parent.join(summary["name"].as_str().ok_or("无效名称。")?);
        if target.try_exists()?{return Err("已有同名目录，请选择其他位置。".into())}
        let tmp=tempfile::tempdir_in(parent)?;
        let dir=tmp.path().join("pack");
        transfer::unpack(&pending.path,&dir,transfer::Kind::Game)?;
        verify(&dir,token)?.ok_or("不支持的整合包。")?;
        fs::rename(dir,&target)?;
        return crate::register(app,&mut crate::local_dirs(app)?,target.join("Game"))
    }
    let game=crate::find(app,id)?;
    let tmp=tempfile::tempdir_in(game.root()?)?;
    transfer::unpack(&pending.path,tmp.path(),transfer::Kind::Game)?;
    let meta=match verify(tmp.path(),token)?{
        Some(m)=>json!({"schema":2,"loader":m.loader,"mods":m.mods}),
        None=>crate::library::json_file(&tmp.path().join(MANIFEST))?
    };
    bundles::apply_mods(&game,tmp.path(),&meta,configs)?;
    Ok(Some(id.to_owned()))
}
pub fn adjacent()->Option<(PathBuf,String,String)>{
    let exe=std::env::current_exe().ok()?;
    let dir=exe.parent()?;
    let file=dir.join(MANIFEST);
    if !file.is_file(){return None}
    let text=crate::library::read(&file,MAX_MANIFEST).ok()?;
    let m=parse(text.as_bytes()).ok()?.1?;
    let game=dir.join("Game");
    (m.game && m.launcher && games::is_game(&game)).then(||(game,m.name,format!("local-pack-{}",&sha(text.as_bytes())[..16])))
}

#[cfg(test)]
mod tests{
    use super::*;
    fn fixture(root:&Path)->Res<Game>{
        for (name,body) in [
            ("CasualtiesUnknown.exe","test"),("UnityPlayer.dll","test"),("CasualtiesUnknown_Data/level0","test"),
            ("BepInEx/core/BepInEx.Preloader.dll","test"),("winhttp.dll","test"),
            ("BepInEx/plugins/Wanted/main.dll","test"),("BepInEx/plugins/Wanted/private/secret.json","private"),
            ("BepInEx/plugins/Wanted/debug.log","log"),("BepInEx/plugins/Wanted/player.sv","save"),
            ("BepInEx/plugins/Unselected.dll","ignored"),("BepInEx/config/example.cfg","a=1"),
            ("BepInEx/config/test.dpapi","ignore"),("CasualtiesUnknown_Data/custommusic/personal.mp3","ignore"),
            ("_dev/source.txt","exclude"),("arbitrary.txt","exclude")
        ]{
            let file=root.join(name);fs::create_dir_all(file.parent().unwrap())?;fs::write(file,body)?;
        }
        let mut game=Game{id:"fixture".into(),name:"test".into(),build:"1".into(),loader:String::new(),path:Some(root.to_owned()),progress:None,mods:vec![]};
        games::inspect(&mut game);
        Ok(game)
    }
    fn options()->Options{Options{name:"我的整合包".into(),author:"test".into(),notes:"测试".into(),mods:vec!["Wanted".into()],configs:true,game:true,launcher:true,sign:true}}
    #[test]
    fn signed_full_roundtrip()->Res<()>{
        let tmp=tempfile::tempdir()?;
        let root=tmp.path();
        let game=fixture(&root.join("example"))?;
        let exe=root.join("launcher.exe");
        fs::write(&exe,"launcher")?;fs::write(root.join("WebView2Loader.dll"),"dll")?;
        let identity=root.join("key.dpapi");
        let key=keypair(&identity)?;
        assert_eq!(key.public_key().as_ref(),keypair(&identity)?.public_key().as_ref());
        let zip=root.join("test.zip");
        let mut events=Vec::new();
        export_to(&game,&zip,&options(),Some(&key),Some(&exe),|s,n,total|events.push((s.to_string(),n,total)))?;
        assert!(events.windows(2).all(|pair| pair[0].1<=pair[1].1));
        assert!(events.iter().any(|(_,done,total)| *done==0 && *total>0));
        let (phase,done,total)=events.last().unwrap();
        assert_eq!(phase,"导出完成");
        assert_eq!(done,total);
        assert!(*total>0);
        let (summary,pending)=inspect(&zip)?;
        assert_eq!(summary["fingerprint"],sha(key.public_key().as_ref()));
        assert_eq!(summary["count"],1);
        let dir=root.join("staged");
        transfer::unpack(&zip,&dir,transfer::Kind::Game)?;
        verify(&dir,&pending.token)?.unwrap();
        assert!(games::is_game(&dir.join("Game")));
        for name in ["未知伤亡启动器.exe","WebView2Loader.dll","Game/BepInEx/plugins/Wanted/main.dll","Game/BepInEx/config/example.cfg"]{assert!(dir.join(name).is_file())}
        for name in ["_dev","arbitrary.txt","BepInEx/plugins/Unselected.dll","BepInEx/plugins/Wanted/debug.log","BepInEx/plugins/Wanted/player.sv","BepInEx/plugins/Wanted/private","CasualtiesUnknown_Data/custommusic"]{assert!(!dir.join("Game").join(name).exists())}
        let changed=dir.join("Game/BepInEx/plugins/Wanted/main.dll");
        fs::write(&changed,"changed")?;assert!(verify(&dir,&pending.token).is_err());
        fs::write(&changed,"test")?;
        fs::write(dir.join("extra.dll"),"unexpected")?;assert!(verify(&dir,&pending.token).is_err());
        let raw=fs::read_to_string(dir.join(MANIFEST))?;
        assert!(parse(raw.replace("我的整合包","altered").as_bytes()).is_err());
        assert!(export_to(&game,&zip,&options(),Some(&key),Some(&exe),|_,_,_|{}).is_err());
        Ok(())
    }
    #[test]
    fn mods_only_roundtrip()->Res<()>{
        let tmp=tempfile::tempdir()?;let root=tmp.path();
        let game=fixture(&root.join("example"))?;
        let options=Options{sign:false,launcher:false,game:false,configs:false,..options()};
        let zip=root.join("test.zip");
        export_to(&game,&zip,&options,None,None,|_,_,_|{})?;
        let (summary,pending)=inspect(&zip)?;
        assert_eq!(summary["fingerprint"],"");
        let dir=root.join("staged");
        transfer::unpack(&zip,&dir,transfer::Kind::Game)?;
        let m=verify(&dir,&pending.token)?.unwrap();
        assert!(!dir.join("Game").exists()&&!dir.join("config").exists());
        let dest=root.join("dest");fs::create_dir_all(&dest)?;
        let target=Game{path:Some(dest.clone()),mods:vec![],..game};
        bundles::apply_mods(&target,&dir,&serde_json::to_value(m)?,false)?;
        assert!(dest.join("BepInEx/plugins/Wanted/main.dll").is_file());
        Ok(())
    }
}
