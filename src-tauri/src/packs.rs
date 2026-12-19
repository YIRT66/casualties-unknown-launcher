use crate::{games::{self,Game}, safe_name, transfer::{self, Kind}, Res};
use serde::{Deserialize,Serialize};
use std::{collections::HashSet,fs,io::Read,path::{Path,PathBuf}};
use tauri::AppHandle;

const INDEX:&str="https://thunderstore.io/c/casualties-unknown/api/v1/package/";
const LOADER:&str="BepInEx-BepInExPack";

#[derive(Clone,Serialize,Debug)]
pub struct LocalMod {pub name:String,pub enabled:bool,pub kind:String,pub marker:bool}

pub fn list(game:&Game)->Vec<LocalMod> {
    let mut mods=Vec::new();
    for (root,enabled) in [(game.plugins(),true),(game.disabled(),false)] {
        let Ok(root)=root else {continue};
        let Ok(files)=fs::read_dir(&root) else {continue};
        for entry in files.flatten() {
            let name=entry.file_name().to_string_lossy().into_owned();
            let path=entry.path();
            let lower=name.to_ascii_lowercase();
            if !safe_name(&name) || name.starts_with('.') || lower.ends_with(".disabled") || path.is_symlink() {continue}
            let kind=if path.is_dir() {"目录".to_owned()} else {
                let ext=path.extension().unwrap_or_default().to_string_lossy().to_ascii_lowercase();
                if ext!="dll" && !(game.loader=="CML" && matches!(ext.as_str(),"zip"|"rar"|"7z"|"tar"|"lua")) {continue}
                ext.to_ascii_uppercase()
            };
            let marker=enabled && game.loader=="CML" && root.join(format!("{name}.disabled")).exists();
            mods.push(LocalMod{name,enabled:enabled && !marker,kind,marker})
        }
    }
    mods.sort_by_key(|m|m.name.to_lowercase());
    mods
}

fn check_dir(root:&Path,dir:&Path)->Res<()> {
    let mut current=root.to_owned();
    for part in dir.strip_prefix(root)?.components() {
        current.push(part);
        if current.exists() && !current.canonicalize()?.starts_with(root.canonicalize()?) {
            return Err("模组目录指向了游戏目录之外，已停止操作。".into())
        }
    }
    Ok(())
}

pub fn toggle(game:&Game,name:&str,enabled:bool)->Res<()> {
    games::check_stopped()?;
    let item=game.mods.iter().find(|m|m.name==name && m.enabled!=enabled).ok_or("模组列表已变化，请刷新。")?;
    if item.marker {return Err("此模组由外部 .disabled 文件停用，请先检查原有标记。".into())}
    let (active,off)=(game.plugins()?,game.disabled()?);
    check_dir(game.root()?,&active)?;
    check_dir(game.root()?,&off)?;
    let (from,to)=if enabled {(&off,&active)} else {(&active,&off)};
    fs::create_dir_all(to)?;
    if to.join(name).exists(){return Err("目标已有同名模组，未覆盖任何文件。".into())}
    let mut moves=vec![(from.join(name),to.join(name))];
    if game.loader=="BepInEx" && name.eq_ignore_ascii_case("Together") && from.join(name).join("CasualtiesMP.dll").is_file(){
        let patch=game.root()?.join("BepInEx/patchers/CT_AutoUpdateApplier.dll");
        let parked=off.join(".patchers/CT_AutoUpdateApplier.dll");
        crate::library::safe_path(game.root()?,&patch)?;
        crate::library::safe_path(game.root()?,&parked)?;
        let pair=if enabled{(parked,patch)}else{(patch,parked)};
        if pair.0.is_file(){moves.push(pair)}
    }
    commit(moves)
}

#[derive(Deserialize)]
struct Entry {
    name:String,owner:String,is_deprecated:bool,has_nsfw_content:bool,
    versions:Vec<Version>,categories:Vec<String>
}
#[derive(Deserialize)]
struct Version {
    description:String,version_number:String,dependencies:Vec<String>,downloads:u64,file_size:u64,is_active:bool,
}
#[derive(Clone,Serialize,Debug)]
pub struct Package {
    pub id:String,pub name:String,pub owner:String,pub version:String,pub description:String,
    pub downloads:u64,pub bytes:u64,pub dependencies:Vec<String>,pub categories:Vec<String>
}
impl Package {
    fn full(&self)->String{format!("{}-{}",self.id,self.version)}
    fn url(&self)->String{format!("https://thunderstore.io/package/download/{}/{}/{}/",self.owner,self.name,self.version)}
}

fn valid_token(s:&str)->bool {
    !s.is_empty() && s.len()<120 && s.bytes().all(|b|b.is_ascii_alphanumeric() || b==b'_')
}

pub fn fetch() -> Res<Vec<Package>> {
    let response=transfer::get(&transfer::client()?,INDEX)?.error_for_status()?;
    let entries:Vec<Entry>=serde_json::from_reader(response.take(24*1024*1024))?;
    let mut catalog=Vec::new();
    for item in entries {
        if item.is_deprecated || item.has_nsfw_content || !valid_token(&item.name) || !valid_token(&item.owner) ||
          ["r2modman","GaleModManager"].contains(&item.name.as_str()) {continue}
        let Some(v)=item.versions.iter().find(|v|v.is_active) else {continue};
        if !v.version_number.split('.').all(|s|s.parse::<u32>().is_ok()){continue}
        catalog.push(Package{id:format!("{}-{}",item.owner,item.name),name:item.name,owner:item.owner,
            version:v.version_number.clone(),description:v.description.clone(),downloads:item.versions.iter().map(|i|i.downloads).sum(),
            bytes:v.file_size,dependencies:v.dependencies.clone(),categories:item.categories})
    }
    catalog.sort_by_key(|p|std::cmp::Reverse(p.downloads));
    Ok(catalog)
}

fn matches_pack(item:&LocalMod,p:&Package)->bool {
    let name=item.name.to_ascii_lowercase();
    name==p.full().to_ascii_lowercase() || name==format!("{}.zip",p.full().to_ascii_lowercase()) ||
        name==format!("{}.dll",p.name.to_ascii_lowercase()) || name==p.name.to_ascii_lowercase() ||
        name.starts_with(&format!("{}-",p.id.to_ascii_lowercase())) ||
        name.starts_with(&format!("{} ",p.name.to_ascii_lowercase()))
}

pub fn plan(game:&Game,catalog:&[Package],id:&str)->Res<Vec<Package>> {
    game.root()?;
    if game.loader=="冲突" {return Err("检测到两套加载器，请先处理冲突。".into())}
    if id==LOADER && !game.loader.is_empty() {return Err("此版本已有加载器，无需重复安装。".into())}
    let mut queue=vec![id];
    if game.loader.is_empty() {queue.push(LOADER)}
    let mut seen=HashSet::new();
    let mut plan=Vec::new();
    while let Some(key)=queue.pop() {
        if !seen.insert(key) || (key==LOADER && !game.loader.is_empty()) {continue}
        let p=catalog.iter().find(|p|p.id==key).ok_or_else(||format!("暂时找不到依赖 {key}，请刷新目录。"))?;
        if let Some(existing)=game.mods.iter().find(|m|matches_pack(m,p)) {
            if !existing.enabled {return Err(format!("请先在本地模组中启用 {}。",existing.name).into())}
            if key==id {return Err(format!("已存在同名模组 {}，不会重复安装。",existing.name).into())}
            continue
        }
        for dep in &p.dependencies {
            let (name,_)=dep.rsplit_once('-').ok_or("模组依赖格式无效。")?;
            queue.push(name);
        }
        plan.push(p.clone());
    }
    if plan.len()>32 || plan.iter().map(|p|p.bytes).sum::<u64>()>1024*1024*1024 {
        return Err("本次下载的模组过多或总大小超过 1 GB。".into())
    }
    Ok(plan)
}

fn prepare(file:&Path, temp:&Path, game:&Game, base:&str, moves:&mut Vec<(PathBuf,PathBuf)>)->Res<()> {
    let root=game.root()?;
    let plugins=if game.loader=="CML" {root.join("Mods")} else {root.join("BepInEx/plugins")};
    check_dir(root,&plugins)?;
    if game.loader=="CML" {
        transfer::unpack(file,temp,Kind::Check)?;
        moves.push((file.to_owned(),plugins.join(format!("{base}.zip"))))
    } else {
        let dir=temp.join(base);
        fs::create_dir(&dir)?;
        transfer::unpack(file,&dir,Kind::Plugin)?;
        moves.push((dir,plugins.join(base)));
    }
    Ok(())
}

fn prepare_loader(file:&Path,stage:&Path,root:&Path,moves:&mut Vec<(PathBuf,PathBuf)>)->Res<()> {
    if root.join("CasualtiesUnknown_Data/Managed/CasualtiesLoader.dll").exists() {
        return Err("发现残留 CML 文件，已暂停安装以免两套加载器冲突。".into())
    }
    let dir=stage.join("loader");
    transfer::unpack(file,&dir,Kind::Loader)?;
    for name in ["BepInEx","doorstop_config.ini",".doorstop_version","winhttp.dll"] {
        let src=dir.join(name);
        if !src.exists() {return Err("下载的加载器不完整。".into())}
        moves.push((src,root.join(name)))
    }
    Ok(())
}

pub(crate) fn commit(moves:Vec<(PathBuf,PathBuf)>)->Res<()> {
    games::check_stopped()?;
    for (_,dest) in &moves {
        if dest.try_exists()? {return Err(format!("已存在 {}，未覆盖原文件。",dest.display()).into())}
    }
    for (i,(src,dest)) in moves.iter().enumerate() {
        let result=(||->Res<()> {
            fs::create_dir_all(dest.parent().ok_or("无效的目标路径。")?)?;
            if dest.try_exists()? {return Err("目标文件已存在。".into())}
            fs::rename(src,dest)?;
            Ok(())
        })();
        if let Err(e)=result {
            for (source,target) in moves[..i].iter().rev() {
                if let Err(err)=fs::rename(target,source) {
                    return Err(format!("安装中断。无法回退 {}，请检查目录。{err}",target.display()).into())
                }
            }
            return Err(e)
        }
    }
    Ok(())
}

pub fn install(app:Option<&AppHandle>,game:&Game,packages:&[Package])->Res<()> {
    games::check_stopped()?;
    let root=game.root()?;
    let tmp=tempfile::Builder::new().prefix(".cu-download-").tempdir_in(root)?;
    let client=transfer::client()?;
    let mut moves=Vec::new();
    for p in packages {
        let file=tmp.path().join(format!("{}.zip",p.full()));
        transfer::download(&client,app,&p.url(),&file,&p.name,300*1024*1024,p.bytes)?;
        if p.id==LOADER {prepare_loader(&file,tmp.path(),root,&mut moves)?;}
        else {prepare(&file,tmp.path(),game,&p.full(),&mut moves)?}
    }
    commit(moves)
}

pub fn install_zip(game:&Game,file:&Path,staging:&Path,name:&str)->Res<()> {
    let mut moves=Vec::new();
    prepare(file,staging,game,name,&mut moves)?;
    commit(moves)
}

pub fn import(game:&Game)->Res<bool>{
    let plugins=game.plugins()?;
    check_dir(game.root()?,&plugins)?;
    let Some(file)=rfd::FileDialog::new().set_title("选择可信的本地模组").add_filter("模组",&["zip","dll"]).pick_file() else {return Ok(false)};
    let base=file.file_stem().unwrap_or_default().to_string_lossy();
    if !safe_name(&base){return Err("文件名无效。".into())}
    let tmp=tempfile::Builder::new().prefix(".cu-import-").tempdir_in(game.root()?)?;
    let staged=tmp.path().join("package");
    fs::copy(&file,&staged)?;
    if crate::upstream::import_known(game,tmp.path(),&staged)?{return Ok(true)}
    let mut moves=Vec::new();
    if file.extension().is_some_and(|s|s.eq_ignore_ascii_case("dll")){
        moves.push((staged,plugins.join(format!("{base}.dll"))));
    } else {prepare(&staged,tmp.path(),game,&base,&mut moves)?}
    commit(moves)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(root:&Path,loader:&str)->Game {
        Game{id:"test".into(),name:"测试".into(),path:Some(root.to_owned()),loader:loader.into(),mods:vec![],progress:None,build:String::new()}
    }
    #[test]
    fn refuses_overwrite() {
        let t=tempfile::tempdir().unwrap();
        let from=t.path().join("a");
        let to=t.path().join("b");
        fs::write(&from,b"new").unwrap();fs::write(&to,b"old").unwrap();
        assert!(commit(vec![(from,to.clone())]).is_err());
        assert_eq!(fs::read(to).unwrap(),b"old");
    }
    #[test]
    #[ignore="在线验证，只写入临时测试目录"]
    fn live_store() -> Res<()> {
        let catalog=fetch()?;
        println!("Thunderstore: {} packages",catalog.len());
        for loader in ["CML","BepInEx",""] {
            let folder=tempfile::tempdir()?;
            let mut game=fixture(folder.path(),loader);
            let steps=plan(&game,&catalog,"Jimmyking-QoL_Unknown")?;
            install(None,&game,&steps)?;
            if loader.is_empty(){
                assert!(folder.path().join("BepInEx/core/BepInEx.Preloader.dll").is_file());
                game.loader="BepInEx".into();
            }
            game.mods=list(&game);
            let name=game.mods[0].name.clone();
            println!("{}: {name}", game.loader);
            toggle(&game,&name,false)?;
            game.mods=list(&game);
            assert!(!game.mods[0].enabled);
            toggle(&game,&name,true)?;
            assert!(list(&game)[0].enabled);
        }
        Ok(())
    }
}
