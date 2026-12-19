use crate::{games::{Game,check_stopped},packs,transfer::{self,Kind},library::{safe_path,regular,json_file},safe_name,Res};
use std::{fs,io::Write,path::{Path,PathBuf},os::windows::process::CommandExt,process::Command};
use zip::write::SimpleFileOptions;
use serde_json::json;

fn add_tree(zip:&mut zip::ZipWriter<fs::File>,path:&Path,rel:&str,depth:u8,left:&mut u64,config:bool)->Res<()>{
    if !regular(path) || depth==0 || !safe_name(path.file_name().unwrap_or_default().to_string_lossy().as_ref()){return Err("整合包中存在链接、无效名称或目录过深。".into())}
    if path.is_dir(){
        for e in fs::read_dir(path)?{
            let e=e?;
            add_tree(zip,&e.path(),&format!("{rel}/{}",e.file_name().to_string_lossy()),depth-1,left,config)?;
        }
    }else{
        let n=rel.to_lowercase();
        if n.ends_with(".cu-bak") || n.ends_with(".log") || n.ends_with(".sv") || n.ends_with(".dpapi"){return Ok(())}
        if config && ![".ini",".cfg",".json",".conf",".toml",".yaml",".yml"].iter().any(|s|n.ends_with(s)){return Ok(())}
        *left=left.checked_sub(path.metadata()?.len()).ok_or("整合包超过 2 GB。")?;
        zip.start_file(rel,SimpleFileOptions::default())?;
        std::io::copy(&mut fs::File::open(path)?,zip)?;
    }
    Ok(())
}
pub(crate) fn config_dirs(game:&Game)->&'static [&'static str]{
    if game.loader=="CML"{&["CML/bepinex/config","CML/mod-settings"]}else{&["BepInEx/config"]}
}
fn export(game:&Game,dest:&Path,configs:bool)->Res<()>{
    let root=game.root()?;
    let plugins=game.plugins()?;
    safe_path(root,&plugins)?;
    if dest.try_exists()?{return Err("为避免覆盖原文件，请选择新文件名。".into())}
    let parent=dest.parent().ok_or("目标路径无效。")?;
    if parent.canonicalize()?.starts_with(root.canonicalize()?){return Err("请将整合包导出到游戏目录以外。".into())}
    let temp=tempfile::NamedTempFile::new_in(parent)?;
    let mut zip=zip::ZipWriter::new(temp.reopen()?);
    let selected:Vec<_>=game.mods.iter().filter(|m|m.enabled).map(|m|&m.name).collect();
    if selected.is_empty(){return Err("当前版本没有已启用的模组。".into())}
    zip.start_file("cu-pack.json",SimpleFileOptions::default())?;
    zip.write_all(&serde_json::to_vec_pretty(&json!({"schema":1,"loader":game.loader,"build":game.build,"mods":selected,"configs":configs}))?)?;
    let mut left=2u64<<30;
    for name in selected{add_tree(&mut zip,&plugins.join(name),&format!("mods/{name}"),14,&mut left,false)?}
    if configs{
        for dir in config_dirs(game){
            let path=root.join(dir);
            safe_path(root,&path)?;
            if path.is_dir(){add_tree(&mut zip,&path,&format!("config/{dir}"),12,&mut left,true)?}
        }
    }
    zip.finish()?.sync_all()?;
    temp.persist_noclobber(dest)?;
    Ok(())
}
fn config_moves(root:&Path,dir:&Path,target:&Path,depth:u8,moves:&mut Vec<(PathBuf,PathBuf)>)->Res<()>{
    if depth==0{return Err("配置目录过深。".into())}
    for e in fs::read_dir(dir)?{
        let e=e?;
        let out=target.join(e.file_name());
        safe_path(root,&out)?;
        if e.path().is_dir(){config_moves(root,&e.path(),&out,depth-1,moves)?}
        else{
            let n=e.file_name().to_string_lossy().to_lowercase();
            if ![".ini",".cfg",".json",".conf",".toml",".yaml",".yml"].iter().any(|s|n.ends_with(s)){return Err("配置目录包含未知文件类型。".into())}
            if !out.try_exists()?{moves.push((e.path(),out))}
        }
    }
    Ok(())
}
fn import(game:&Game,src:&Path,configs:bool)->Res<()>{
    let root=game.root()?;
    let stage=tempfile::tempdir_in(root)?;
    let tmp=stage.path();
    transfer::unpack(src,tmp,Kind::Game)?;
    let m=json_file(&tmp.join("cu-pack.json")).map_err(|_|"未找到有效的 CU 整合包清单。")?;
    if m["schema"]!=1{return Err("请使用新版整合包导入入口。".into())}
    apply_mods(game,tmp,&m,configs)
}
pub(crate) fn apply_mods(game:&Game,tmp:&Path,m:&serde_json::Value,configs:bool)->Res<()>{
    let root=game.root()?;
    let plugins=game.plugins()?;
    safe_path(root,&plugins)?;
    if m["loader"]!=game.loader{return Err("整合包的格式或加载器与当前版本不符。".into())}
    let names=m["mods"].as_array().ok_or("整合包缺少模组列表。")?;
    if names.is_empty() || names.len()>2000{return Err("整合包模组数量无效。".into())}
    let mut moves=vec![];
    for v in names{
        let name=v.as_str().filter(|n|safe_name(n)&&!n.starts_with('.')).ok_or("整合包包含无效模组路径。")?;
        let p=tmp.join("mods").join(name);
        let n=name.to_lowercase();
        if !p.is_dir() && !(p.is_file() && [".zip",".dll",".lua",".7z",".rar",".tar"].iter().any(|s|n.ends_with(s))){return Err("清单与模组文件不符。".into())}
        if game.mods.iter().any(|item|item.name.eq_ignore_ascii_case(name)){return Err(format!("{name} 已存在，未覆盖现有模组。").into())}
        moves.push((p,plugins.join(name)))
    }
    if configs{
        for dir in config_dirs(game){
            let p=tmp.join("config").join(dir);
            if p.is_dir(){config_moves(root,&p,&root.join(dir),12,&mut moves)?}
        }
    }
    if m["schema"]==2 && game.loader=="BepInEx" && names.iter().any(|v|v.as_str().is_some_and(|n|n.eq_ignore_ascii_case("Together"))){
        let rel="BepInEx/patchers/CT_AutoUpdateApplier.dll";
        let src=tmp.join("extras").join(rel);
        if src.is_file(){safe_path(root,&root.join(rel))?;moves.push((src,root.join(rel)))}
    }
    packs::commit(moves)
}

pub fn cml(game:&Game,src:&Path)->Res<()>{
    check_stopped()?;
    if !game.loader.is_empty(){return Err("此版本已安装加载器，不能叠加安装。".into())}
    let root=game.root()?;
    let tmp=tempfile::tempdir()?;
    transfer::unpack(src,tmp.path(),Kind::Game)?;
    let package=std::iter::once(tmp.path().to_owned()).chain(fs::read_dir(tmp.path())?.flatten().map(|e|e.path()))
        .find(|p|p.join("tools/CasualtiesLoader.Tools.exe").is_file() && p.join("runtime/CasualtiesLoader.dll").is_file())
        .ok_or("请选择包含 tools 和 runtime 的 CML 完整发行包。")?;
    let result=Command::new(package.join("tools/CasualtiesLoader.Tools.exe")).current_dir(&package)
        .arg("install").arg("--game").arg(root).arg("--source").arg(package.join("runtime")).arg("--standalone")
        .creation_flags(0x08000000).output()?;
    if !result.status.success(){return Err(format!("CML 安装器返回失败。{}",String::from_utf8_lossy(&result.stderr).chars().take(300).collect::<String>()).into())}
    for name in ["welcome.html","avatar.jpg"]{
        let from=package.join("resources").join(name);
        let dest=root.join("CML").join(name);
        safe_path(root,&dest)?;
        if from.is_file() && !dest.exists(){fs::create_dir_all(root.join("CML"))?;fs::copy(from,dest)?;}
    }
    Ok(())
}
pub fn action(game:&Game,action:&str,configs:bool)->Res<bool>{
    check_stopped()?;
    let dlg=rfd::FileDialog::new().add_filter("ZIP",&["zip"]);
    match action{
        "export"=>{
            let Some(target)=dlg.set_title("导出当前启用的模组").set_file_name("CU-Modpack.zip").save_file() else{return Ok(false)};
            export(game,&target,configs)?
        }
        "import"|"cml"=>{
            let Some(src)=dlg.set_title(if action=="cml"{"选择可信的 CML 发行包"}else{"选择可信的 CU 整合包"}).pick_file() else{return Ok(false)};
            if action=="cml"{cml(game,&src)?}else{import(game,&src,configs)?}
        }
        _=>return Err("不支持的操作。".into())
    }
    Ok(true)
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn pack_roundtrip(){
        let tmp=tempfile::tempdir().unwrap();
        let root=tmp.path().join("game");
        fs::create_dir_all(root.join("Mods")).unwrap();
        fs::create_dir_all(root.join("CML/mod-settings/example")).unwrap();
        fs::write(root.join("Mods/test.dll"),b"example").unwrap();
        fs::write(root.join("CML/mod-settings/example/settings.json"),b"{}").unwrap();
        let mut g=Game{id:"test".into(),name:"test".into(),build:"1".into(),loader:"CML".into(),path:Some(root.clone()),progress:None,mods:vec![]};
        g.mods=packs::list(&g);
        let zip=tmp.path().join("bundle.zip");
        export(&g,&zip,true).unwrap();
        let dest=tmp.path().join("second");
        fs::create_dir(&dest).unwrap();
        g.path=Some(dest.clone());g.mods.clear();
        import(&g,&zip,true).unwrap();
        assert_eq!(fs::read(dest.join("Mods/test.dll")).unwrap(),b"example");
        assert!(dest.join("CML/mod-settings/example/settings.json").is_file());
        assert!(import(&g,&zip,true).is_err());
    }
}
