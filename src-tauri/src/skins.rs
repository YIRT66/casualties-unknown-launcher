use crate::{games::{Game,check_stopped},library::{safe_path,regular,read,write_atomic},Res,safe_name};
use serde_json::{json,Value};
use std::{fs,io::{Read,Write},path::{Path,PathBuf}};
use base64::{Engine,engine::general_purpose::STANDARD};

fn paths(game:&Game,mode:&str,species:&str,slot:u8)->Res<(PathBuf,PathBuf,PathBuf)>{
    if !matches!(species,"Exp"|"Milky"|"Dune") || slot>9 || !matches!(mode,"player"|"multi"){return Err("皮肤类型或槽位不正确。".into())}
    let root=game.root()?;
    let dir=match game.loader.as_str(){"CML"=>root.join("CML/bepinex"),"BepInEx"=>root.join("BepInEx"),_=>return Err("请先安装 CML 或 BepInEx。".into())};
    let sprites=dir.join("plugins/CustomSprites");
    let (folder,config)=if mode=="multi"{
        (sprites.join(format!("st{slot}")),dir.join("config/noah.casualtiesunknown.multiplayerspritereplacer.cfg"))
    }else{
        (sprites.join(species).join(if slot==0{"default".to_string()}else{format!("slot{slot}")}),dir.join("config/com.yourname.spritereplacer.cfg"))
    };
    safe_path(root,&config)?;
    safe_path(root,&folder)?;
    Ok((folder,config,sprites))
}
pub(crate) fn installed(game:&Game,mode:&str)->bool{
    let check=|name:&str|{
        let n=name.to_ascii_lowercase().replace(['-','_',' '],"");
        if mode=="player"{n=="bodyspritereplacer.dll" || n=="playerspritereplacer.dll"}else{n.contains("multiplayerspritereplacer") && n.ends_with(".dll")}
    };
    contains_plugin(game,check)
}
pub(crate) fn contains_plugin(game:&Game,check:impl Fn(&str)->bool)->bool{
    for m in game.mods.iter().filter(|m|m.enabled) {
        if check(&m.name){return true}
        let Ok(plugins)=game.plugins() else{continue};
        let path=plugins.join(&m.name);
        if safe_path(game.root().unwrap(),&path).is_err(){continue}
        if path.is_dir(){
            let mut dirs=vec![(path,0)];
            while let Some((dir,depth))=dirs.pop(){
                for f in fs::read_dir(dir).into_iter().flatten().flatten().take(400){
                    if !regular(&f.path()){continue}
                    if f.path().is_file() && check(&f.file_name().to_string_lossy()){return true}
                    if depth<2 && f.path().is_dir(){dirs.push((f.path(),depth+1))}
                }
            }
        }else if m.kind=="ZIP"{
            if let Some(zip)=fs::File::open(path).ok().and_then(|f|zip::ZipArchive::new(f).ok()){
                if zip.file_names().any(|n|check(n.rsplit(['/', '\\']).next().unwrap_or(""))){return true}
            }
        }
    }
    false
}
fn valid_png(data:&[u8])->bool{
    if data.len()<33 || !data.starts_with(b"\x89PNG\r\n\x1a\n") || &data[12..16]!=b"IHDR"{return false}
    let dim=|offset|u32::from_be_bytes(data[offset..offset+4].try_into().unwrap());
    (1..=2048).contains(&dim(16)) && (1..=2048).contains(&dim(20))
}
fn images(folder:&Path)->Vec<PathBuf>{
    let mut result=vec![];
    for child in ["Head","Body","WoundView",""]{
        let dir=folder.join(child);
        if !regular(&dir){continue}
        for entry in fs::read_dir(&dir).into_iter().flatten().flatten().take(500){
            let p=entry.path();
            if regular(&p) && p.is_file() && p.extension().is_some_and(|e|e.eq_ignore_ascii_case("png")){result.push(p)}
        }
    }
    result.sort_by_key(|p|{
        let n=p.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
        if n.ends_with("headback.png"){0}else if n.ends_with("eyeopen.png") || n.ends_with("eyes.png"){1}else if n.ends_with("uptorso.png"){2}else{3}
    });
    result
}
fn preview(path:&Path)->Option<String>{
    if path.metadata().ok()?.len()>150_000{return None}
    let data=fs::read(path).ok()?;
    valid_png(&data).then(||format!("data:image/png;base64,{}",STANDARD.encode(data)))
}
pub fn scan(game:&Game,mode:&str,species:&str)->Res<Value>{
    let (_,cfg,sprites)=paths(game,mode,species,0)?;
    let content=if cfg.is_file(){read(&cfg,512*1024)?}else{String::new()};
    let mut slots=vec![];
    for i in 0..=9{
        let (path,_,_)=paths(game,mode,species,i)?;
        let list=images(&path);
        let pic=list.first().and_then(|p|preview(p));
        let eye=list.iter().find(|p|{let f=p.to_string_lossy().to_ascii_lowercase();f.ends_with("eyeopen.png")||f.ends_with("eyes.png")}).and_then(|p|preview(p));
        slots.push(json!({"slot":i,"count":list.len(),"preview":pic,"eye":eye,"exists":path.is_dir()}))
    }
    let backup=cfg.with_extension("cfg.cu-bak");
    let installed=installed(game,mode);
    Ok(json!({"installed":installed,"slots":slots,"root":sprites,"config":content,"backup":regular(&backup),"file":cfg}))
}
fn read_pack(src:&Path,dst:&Path)->Res<usize>{
    let mut zip=zip::ZipArchive::new(fs::File::open(src)?)?;
    if zip.len()>2400{return Err("皮肤包文件过多。".into())}
    let mut count=0;
    let mut total=0;
    for i in 0..zip.len(){
        let file=zip.by_index(i)?;
        if file.is_dir(){continue}
        let rel=file.name().replace('\\',"/");
        let parts=rel.split('/').collect::<Vec<_>>();
        let name=parts.last().unwrap();
        if !name.to_ascii_lowercase().ends_with(".png"){continue}
        if file.is_symlink() || parts.iter().any(|n|!safe_name(n)){return Err("皮肤含有无效路径。".into())}
        let group=if parts.len()>=2{parts[parts.len()-2]}else{""};
        let Some(group)=["Head","Body","WoundView"].iter().find(|n|n.eq_ignore_ascii_case(group)) else {continue};
        if file.size()>4<<20{return Err("单张皮肤图片超过 4 MB。".into())}
        let mut data=vec![];
        file.take((4<<20)+1).read_to_end(&mut data)?;
        total+=data.len();
        if total>32<<20 || data.len()>4<<20 || !valid_png(&data){return Err("图片尺寸无效或皮肤包已超过 32 MB。".into())}
        fs::create_dir_all(dst.join(group))?;
        fs::File::create_new(dst.join(group).join(name)).map_err(|_|"皮肤有重名部件，请每次只导入一个槽位。")?.write_all(&data)?;
        count+=1;
    }
    if count==0{return Err("压缩包应包含 Head、Body 或 WoundView 下的 PNG 部件。".into())}
    Ok(count)
}
fn install_pack(root:&Path,path:&Path,src:&Path)->Res<()>{
    safe_path(root,path)?;
    let stage=tempfile::tempdir_in(root)?;
    let next=stage.path().join("skin");
    read_pack(src,&next)?;
    let dir=root.join(".cu-skin-backups");
    safe_path(root,&dir)?;
    fs::create_dir_all(&dir)?;
    let backup=dir.join(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_nanos().to_string()).join(path.strip_prefix(root)?);
    fs::create_dir_all(path.parent().unwrap())?;
    if path.try_exists()?{fs::create_dir_all(backup.parent().unwrap())?;fs::rename(path,&backup)?;}
    if let Err(e)=fs::rename(next,path){
        if backup.exists(){fs::rename(backup,path)?}
        return Err(e.into())
    }
    Ok(())
}
fn replace_setting(input:&str,section:&str,key:&str,value:&str)->String{
    let nl=if input.contains("\r\n"){"\r\n"}else{"\n"};
    let mut lines:Vec<String>=input.lines().map(String::from).collect();
    let heading=format!("[{section}]");
    let start=lines.iter().position(|l|l.trim_start_matches('\u{feff}').trim()==heading);
    let mut pos=match start{Some(i)=>i+1,None=>{lines.push(heading);lines.len()}};
    while pos<lines.len() && !lines[pos].trim().starts_with('['){
        if lines[pos].split_once('=').is_some_and(|(k,_)|k.trim()==key){
            lines[pos]=format!("{key} = {value}");
            return lines.join(nl)+nl
        }
        pos+=1;
    }
    lines.insert(pos,format!("{key} = {value}"));
    lines.join(nl)+nl
}
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Change{
    pub mode:String,pub species:String,pub slot:u8,pub action:String,
    pub original:Option<String>,pub values:Option<Value>
}
pub fn change(game:&Game,c:Change)->Res<bool>{
    let (path,cfg,_)=paths(game,&c.mode,&c.species,c.slot)?;
    let root=game.root()?;
    if c.action=="open"{
        if !path.is_dir(){return Err("这个槽位还没有目录，导入皮肤后会自动创建。".into())}
        open::that(path)?;return Ok(true)
    }
    if c.action=="backups"{
        let dir=root.join(".cu-skin-backups");
        safe_path(root,&dir)?;
        if !dir.is_dir(){return Err("目前还没有皮肤备份。".into())}
        open::that(dir)?;return Ok(true)
    }
    check_stopped()?;
    if c.action=="import"{
        if c.slot==0 && c.mode=="player"{return Err("默认皮肤为只读，请选择 1 至 9 号槽位。".into())}
        let Some(src)=rfd::FileDialog::new().set_title("选择皮肤 ZIP 或 .casutogether.zip").add_filter("角色皮肤",&["zip"]).pick_file() else{return Ok(false)};
        check_stopped()?;
        install_pack(root,&path,&src)?;
        return Ok(true)
    }
    if c.action!="save" && c.action!="restore"{return Err("未知皮肤操作。".into())}
    let prev=if cfg.is_file(){read(&cfg,512*1024)?}else{String::new()};
    if c.original.as_deref()!=Some(&prev){return Err("配置已变化，请刷新重试。".into())}
    let backup=cfg.with_extension("cfg.cu-bak");
    safe_path(root,&backup)?;
    let mut next=prev.clone();
    if c.action=="restore"{next=read(&backup,512*1024)?}
    else{
        let v=c.values.ok_or("缺少皮肤选项。")?;
        let mut set=|sec:&str,k:&str,val:String|{next=replace_setting(&next,sec,k,&val)};
        if c.mode=="player"{
            if c.slot>0 && images(&path).is_empty(){return Err("请先向选中的槽位导入皮肤。".into())}
            let selected=if c.slot==0{"default".into()}else{format!("slot{}",c.slot)};
            set("General",&format!("{}Slot",c.species),selected.clone());
            set("General","ActiveSlot",selected);
            set("General","BackupCount",v["backups"].as_u64().unwrap_or(5).min(50).to_string());
            set("Multiplayer","ShareSkins",v["share"].as_bool().unwrap_or(true).to_string());
            set("Multiplayer","DownloadSkins",v["download"].as_bool().unwrap_or(true).to_string());
            set("Multiplayer","MaxSkinCacheMB",v["cache"].as_u64().unwrap_or(64).clamp(4,512).to_string());
        }else{
            set("General","Auto Refresh Changed Skins",v["auto"].as_bool().unwrap_or(true).to_string());
            set("General","Auto Refresh Interval Seconds",v["interval"].as_f64().unwrap_or(1.5).clamp(0.5,10.0).to_string());
            set("General","Verbose Logging",v["verbose"].as_bool().unwrap_or(false).to_string());
            if let Some(k)=v["hotkey"].as_str(){
                if k.len()>32 || k.is_empty() || !k.bytes().all(|b|b.is_ascii_alphanumeric()){return Err("快捷键无效。".into())}
                set("Keybinds",&format!("Skin Slot {} (st{})",c.slot,c.slot),k.into());
            }
        }
    }
    fs::create_dir_all(cfg.parent().unwrap())?;
    if !prev.is_empty(){write_atomic(&backup,&prev)?}
    write_atomic(&cfg,&next)?;
    Ok(true)
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn edits_only_one_section(){
        let s="[General]\r\nExpSlot = default\r\n# abc\r\n[Other]\r\nExpSlot = old\r\n";
        let next=replace_setting(s,"General","ExpSlot","slot2");
        assert_eq!(next,"[General]\r\nExpSlot = slot2\r\n# abc\r\n[Other]\r\nExpSlot = old\r\n");
    }
    #[test]
    #[ignore="仅在临时目录中检查已有 .casutogether.zip"]
    fn local_package(){
        let src=Path::new(r"F:\皮肤\Crystal Embedded ExcpieSkin.casutogether.zip");
        if !src.is_file(){return}
        let tmp=tempfile::tempdir().unwrap();
        let dir=tmp.path().join("CustomSprites/Exp/slot1");
        install_pack(tmp.path(),&dir,src).unwrap();
        assert_eq!(images(&dir).len(),55);
        assert!(!dir.join("save.json").exists());
        assert!(preview(&images(&dir)[0]).is_some());
        install_pack(tmp.path(),&dir,src).unwrap();
        assert!(tmp.path().join(".cu-skin-backups").is_dir());
    }
}
