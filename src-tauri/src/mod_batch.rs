use crate::{distribution::{self, Asset}, games::{self, Game}, library::safe_path, nexus, packs::{self,Package}, skins, upstream, Res, Reply};
use serde::Deserialize;
use std::{collections::HashSet, fs, path::Path};
use tauri::{AppHandle, Manager};

#[derive(Deserialize)]
#[serde(tag="source",rename_all="lowercase")]
pub enum Install {
    Author { id:u32, file:u32 },
    Server { asset:Asset },
    Nexus { id:u32, file:u32 },
    Thunder { package:String, version:String },
}

fn detected(game:&Game)->Vec<u32>{
    let mut ids=vec![];
    for (id,files) in [
        (341,&["cucorelib.dll"][..]),
        (67,&["casualtiesmp.dll","krokoshacasualtiesmp.dll"][..]),
        (32,&["rshlib.dll"][..])
    ]{
        if skins::contains_plugin(game,|s|files.iter().any(|n|n.eq_ignore_ascii_case(s))){ids.push(id)}
    }
    if skins::installed(game,"player"){ids.push(15)}
    if skins::installed(game,"multi"){ids.push(74)}
    ids
}

#[tauri::command]
pub async fn known_dependencies(app:AppHandle,id:String)->Reply<Vec<u32>>{
    crate::run(move||Ok(detected(&crate::find(&app,&id)?))).await
}

// 只提交本次新建的加载器或插件。安装前检查全部目的地，发生冲突时不覆盖已有文件。
fn publish(stage:&Path,game:&Game)->Res<()>{
    let root=game.root()?;
    let mut moves=Vec::new();
    if game.loader.is_empty(){
        if root.join("CasualtiesUnknown_Data/Managed/CasualtiesLoader.dll").exists(){
            return Err("请先清理旧 CML 加载器。".into())
        }
        for name in ["BepInEx","doorstop_config.ini",".doorstop_version","winhttp.dll"]{
            let source=stage.join(name);
            if !source.exists(){return Err("加载器文件不完整。".into())}
            moves.push((source,root.join(name)));
        }
    }else{
        let dirs:&[&str]=if game.loader=="CML"{&["Mods"]}else{&["BepInEx/plugins","BepInEx/patchers"]};
        for dir in dirs {
            let source=stage.join(dir);
            if !source.try_exists()?{continue}
            for entry in fs::read_dir(source)? {
                let entry=entry?;
                let target=root.join(dir).join(entry.file_name());
                safe_path(root,&target)?;
                moves.push((entry.path(),target))
            }
        }
    }
    if moves.is_empty(){return Err("未找到可安装文件。".into())}
    packs::commit(moves)
}

fn execute(app:Option<&AppHandle>,game:&Game,items:Vec<Install>,catalog:&[Package],server:&str)->Res<()>{
    games::check_stopped()?;
    if !matches!(game.loader.as_str(),""|"CML"|"BepInEx")||items.is_empty()||items.len()>32 {
        return Err("请检查加载器或安装清单。".into())
    }
    let tmp=tempfile::Builder::new().prefix(".cu-batch-").tempdir_in(game.root()?)?;
    let mut staged=game.clone();
    staged.path=Some(tmp.path().to_owned());
    let mut seen=HashSet::new();
    let mut packages=Vec::new();
    for item in &items {
        if let Install::Thunder{package,version}=item{
            let p=catalog.iter().find(|p|p.id==*package&&p.version==*version).ok_or("模组目录已更新，请重新确认。")?;
            if !seen.insert(p.id.clone()){return Err("重复的依赖项。".into())}
            packages.push(p.clone());
        }
    }
    if !packages.is_empty(){
        if packages.iter().map(|p|p.bytes as u128).sum::<u128>()>1<<30{return Err("依赖下载总量超过限制。".into())}
        for p in &packages {
            for needed in packs::plan(game,catalog,&p.id)?{
                if !seen.contains(&needed.id){return Err("依赖已变化，请重新确认。".into())}
            }
        }
        let add_loader=seen.contains("BepInEx-BepInExPack");
        if game.loader.is_empty()!=add_loader{return Err("加载器状态已变化，请重新确认。".into())}
        packages.sort_by_key(|p|p.id!="BepInEx-BepInExPack");
        packs::install(app,&staged,&packages)?;
        if add_loader {staged.loader="BepInEx".into()}
    }
    staged.plugins()?;
    let mut installed=detected(game);
    let feed=if items.iter().any(|i|matches!(i,Install::Server{..})){Some(distribution::catalog(server)?)}else{None};
    for item in items{
        let (id,file)=match &item{
            Install::Author{id,file}|Install::Nexus{id,file}=>(*id,*file),
            Install::Server{asset} if asset.kind=="mod"=>(asset.mod_id.ok_or("服务器模组缺少编号。")?,asset.file_id.ok_or("服务器文件缺少编号。")?),
            Install::Server{..}=>return Err("只能安装模组。".into()),
            Install::Thunder{..}=>continue,
        };
        upstream::check_version(game,id,file)?;
        if id==0||file==0||installed.contains(&id){return Err(format!("模组 #{id} 已存在或文件无效。").into())}
        if (id==15||id==74)&&installed.iter().any(|m|*m==15||*m==74){
            return Err("请先处理重复的换肤模组。".into())
        }
        installed.push(id);
        staged.mods=game.mods.iter().cloned().chain(packs::list(&staged)).collect();
        match item {
            Install::Author{..}=>upstream::stage(app,&staged,id,file)?,
            Install::Nexus{..}=>{
                let app=app.ok_or("需要桌面客户端。")?;
                nexus::install(app,&staged,id,file,&crate::vault::load(app)?)?;
            },
            Install::Server{asset}=>{
                let (url,assets)=feed.as_ref().ok_or("请刷新服务器清单。")?;
                if !assets.contains(&asset){return Err("服务器清单已更新，请重新确认。".into())}
                let temp=tempfile::tempdir_in(tmp.path())?;
                let archive=temp.path().join("package.zip");
                distribution::get(url,&asset,&archive,app)?;
                if !upstream::import_known(&staged,temp.path(),&archive)?{
                    packs::install_zip(&staged,&archive,temp.path(),&asset.id)?;
                }
            },
            Install::Thunder{..}=>unreachable!()
        }
    }
    if let Some(handle)=app{
        let current=crate::find(handle,&game.id)?;
        let entries=|g:&Game|g.mods.iter().map(|m|(m.name.clone(),m.enabled)).collect::<Vec<_>>();
        if current.path!=game.path||current.loader!=game.loader||entries(&current)!=entries(game){
            return Err("版本目录或模组已变化，请重新确认。".into())
        }
    }
    games::check_stopped()?;
    publish(tmp.path(),game)
}

#[tauri::command]
pub async fn install_mod_batch(app:AppHandle,id:String,items:Vec<Install>,server:String)->Reply<()>{
    crate::with_lock(app,move|app|{
        let catalog=app.state::<crate::State>().catalog.lock().map_err(|_|"请刷新模组目录。")?.clone();
        execute(Some(app),&crate::find(app,&id)?,items,&catalog,&server)
    }).await
}

#[cfg(test)]
mod tests{
    use super::*;
    fn fixture(root:&Path,loader:&str)->Game {
        Game{id:"4576490".into(),name:"测试".into(),loader:loader.into(),path:Some(root.to_owned()),build:String::new(),progress:None,mods:vec![]}
    }
    #[test]
    fn batch_conflict_keeps_originals()->Res<()>{
        let dst=tempfile::tempdir()?;
        let src=tempfile::tempdir()?;
        let game=fixture(dst.path(),"BepInEx");
        for root in [src.path(),dst.path()]{fs::create_dir_all(root.join("BepInEx/plugins"))?}
        let dir=src.path().join("BepInEx/plugins");
        fs::write(dir.join("CUCoreLib.dll"),"lib")?;
        fs::write(dir.join("main.dll"),"new")?;
        let old=game.plugins()?.join("main.dll");
        fs::write(&old,"old")?;
        assert!(publish(src.path(),&game).is_err());
        assert!(!game.plugins()?.join("CUCoreLib.dll").exists());
        assert_eq!(fs::read_to_string(old)?,"old");
        Ok(())
    }
    #[test]
    #[ignore="下载公开加载器、依赖和作者换肤模组，仅安装在临时目录"]
    fn live_skin_bundle()->Res<()>{
        let catalog=packs::fetch()?;
        let root=tempfile::tempdir()?;
        let mut game=fixture(root.path(),"");
        let mut items=packs::plan(&game,&catalog,"Jimmyking-CUCoreLib")?.into_iter()
            .map(|p|Install::Thunder{package:p.id,version:p.version}).collect::<Vec<_>>();
        items.push(Install::Author{id:15,file:4013});
        execute(None,&game,items,&catalog,"")?;
        game.loader="BepInEx".into();
        game.mods=packs::list(&game);
        let found=detected(&game);
        assert!(found.contains(&341)&&found.contains(&15));
        assert!(root.path().join("BepInEx/core/BepInEx.Preloader.dll").is_file());
        Ok(())
    }
}
