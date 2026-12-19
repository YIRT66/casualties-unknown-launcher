use std::{fs,path::Path};
use tauri::{AppHandle,Manager};
use crate::{Res,games::{Game,check_stopped},packs,library::safe_path,transfer::{self,Kind},distribution::checksum};

struct Source {url:&'static str,name:&'static str,sha:&'static str}
fn source(mod_id:u32,file:u32)->Res<Source>{
    Ok(match (mod_id,file){
        (67,4600)=>Source{
            url:"https://github.com/creaturefeaturelarry/casualties-together/releases/download/v5.5.9/MPMod_5.5.9_fullgame1.1.0_bepinex5.4.23.5.zip",
            name:"CasualtiesTogether-Fullgame-5.5.9.zip",sha:"b9eff131e80820c8bce69efb63ddf509d8c8ac281164df09faa0801969bc92e9"},
        (67,3031)=>Source{
            url:"https://github.com/creaturefeaturelarry/casualties-together/releases/download/v5.5.0/MPMod_5.4.1_demo7.0.1_bepinex5.4.23.5.zip",
            name:"CasualtiesTogether-Demo-5.4.1.zip",sha:"2bc62ce1cf5bdd93de5038e46a0d612709a8775c54762fee146c0fa25ca1ca3a"},
        (15,4013)=>Source{
            url:"https://raw.githubusercontent.com/dogederp/CasultiesUnknown_Player-sprite-replacer/6e285012580ded41592e474151fbbfb5d4c91d2f/body-sprite-replacer/plugins/body_sprite_replacer.dll",
            name:"body_sprite_replacer.dll",sha:"fd893444f92bda0c24702173fb508d392ac0064cd6b43a76844598d22be8ee30"},
        _=>return Err("尚未匹配到该文件的作者直链。".into())
    })
}
fn download(source:&Source,dest:&Path,app:Option<&AppHandle>)->Res<()>{
    transfer::download(&transfer::client()?,app,source.url,dest,source.name,64<<20,0)?;
    if checksum(dest)?!=source.sha{return Err("作者发行文件校验失败，未执行安装。".into())}
    Ok(())
}
fn install(game:&Game,stage:&Path,archive:&Path,source:&Source)->Res<()>{
    let root=game.root()?;
    let plugins=game.plugins()?;
    safe_path(root,&plugins)?;
    check_stopped()?;
    if source.name.ends_with(".dll"){
        if crate::skins::installed(game,"player") || crate::skins::installed(game,"multi"){
            return Err("已经存在皮肤替换模组，请先停用重复版本。".into())
        }
        return packs::commit(vec![(archive.to_owned(),plugins.join(source.name))])
    }
    let conflict=game.mods.iter().filter(|m|m.enabled).any(|m|{
        let n=m.name.to_ascii_lowercase();
        n.contains("casualtiestogether") || n=="together" || n=="krokmp" || n=="krokoshacasualtiesmp.dll"
    }) || ["plugins/KrokMP/KrokoshaCasualtiesMP.dll","KrokMP/KrokoshaCasualtiesMP.dll","Together/CasualtiesMP.dll","CasualtiesMP.dll"].iter().any(|p|plugins.join(p).is_file());
    if conflict{return Err("已检测到联机模组，未覆盖。可选择「仅下载」保存新版，或先停用旧版后安装。".into())}
    if game.loader=="CML"{return packs::install_zip(game,archive,stage,source.name.trim_end_matches(".zip"))}
    let extracted=stage.join("unpacked");
    transfer::unpack(archive,&extracted,Kind::Game)?;
    let base=extracted.join("mod/BepInEx");
    let plugin=base.join("plugins/Together");
    let patcher=base.join("patchers/CT_AutoUpdateApplier.dll");
    let target=root.join("BepInEx/patchers/CT_AutoUpdateApplier.dll");
    safe_path(root,&target)?;
    if !plugin.join("CasualtiesMP.dll").is_file() || !patcher.is_file(){return Err("联机发行包结构不符。".into())}
    if plugin.join("CUCoreLib.dll").exists() && game.mods.iter().any(|m|m.enabled && m.name.to_lowercase().contains("cucorelib")){
        return Err("此包自带 CUCoreLib，当前也有独立版本。请先处理重复依赖或选择仅下载。".into())
    }
    packs::commit(vec![(plugin,plugins.join("Together")),(patcher,target)])
}
pub(crate) fn check_version(game:&Game,mod_id:u32,file:u32)->Res<()>{
    if mod_id==67 && ((game.id=="4576510" && file==4600) || (game.id=="4576490" && file==3031)){
        return Err("正式版和试玩版的联机文件不能混装。".into())
    }
    Ok(())
}
// 离线导入也只给校验完全一致的作者发行包使用专用安装流程。
pub(crate) fn import_known(game:&Game,stage:&Path,archive:&Path)->Res<bool>{
    let (m,f)=match archive.metadata()?.len(){
        3_748_838=>(67,4600),
        1_507_786=>(67,3031),
        135_680=>(15,4013),
        _=>return Ok(false)
    };
    let src=source(m,f)?;
    if checksum(archive)?!=src.sha{return Ok(false)}
    check_version(game,m,f)?;
    install(game,stage,archive,&src)?;
    Ok(true)
}
pub(crate) fn stage(app:Option<&AppHandle>,game:&Game,id:u32,file:u32)->Res<()> {
    check_version(game,id,file)?;
    let src=source(id,file)?;
    let dir=tempfile::tempdir_in(game.root()?)?;
    let path=dir.path().join(src.name);
    download(&src,&path,app)?;
    install(game,dir.path(),&path,&src)
}
fn save_download(file:&Path,folder:&Path,src:&Source)->Res<String>{
    fs::create_dir_all(folder)?;
    let target=folder.join(src.name);
    if target.try_exists()?{
        if checksum(&target)?!=src.sha{return Err("下载目录已有不同内容的同名文件，未覆盖。".into())}
    }else{
        // 游戏和下载文件夹可能在不同磁盘，完成复制后再将文件放入下载目录。
        let mut tmp=tempfile::NamedTempFile::new_in(folder)?;
        std::io::copy(&mut fs::File::open(file)?,&mut tmp)?;
        tmp.persist_noclobber(&target)?;
    }
    Ok(format!("已保存至 {}",target.display()))
}
pub fn fetch(app:&AppHandle,game:&Game,mod_id:u32,file:u32,save_only:bool)->Res<String>{
    let src=source(mod_id,file)?;
    if !save_only{check_version(game,mod_id,file)?}
    let folder=if save_only{app.path().download_dir()?}else{game.root()?.to_owned()};
    fs::create_dir_all(&folder)?;
    let tmp=tempfile::tempdir_in(&folder)?;
    let file=tmp.path().join(src.name);
    download(&src,&file,Some(app))?;
    if save_only{
        let result=save_download(&file,&folder,&src)?;
        let _=open::that(folder);
        Ok(result)
    }else{
        if let Err(err)=install(game,tmp.path(),&file,&src){
            // 安装发生冲突时保留已校验的下载结果，避免玩家重复下载。
            if file.is_file(){
                let saved=save_download(&file,&app.path().download_dir()?,&src)?;
                return Err(format!("安装已停止。{err} {saved}").into())
            }
            return Err(err)
        }
        Ok("已从作者发行源下载安装，下次启动游戏时生效。".into())
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    #[ignore="在线下载作者公开发行文件并在临时目录验证安装"]
    fn official_files()->Res<()>{
        for (m,f) in [(67,3031),(67,4600),(15,4013)]{
            let src=source(m,f)?;
            let root=tempfile::tempdir()?;
            let tmp=tempfile::tempdir_in(root.path())?;
            let file=tmp.path().join(src.name);
            download(&src,&file,None)?;
            let mut g=Game{id:"test".into(),name:"test".into(),build:"".into(),progress:None,mods:vec![],path:Some(root.path().to_path_buf()),loader:"BepInEx".into()};
            let folder=tempfile::tempdir()?;
            save_download(&file,folder.path(),&src)?;
            assert_eq!(checksum(&folder.path().join(src.name))?,src.sha);
            save_download(&file,folder.path(),&src)?;
            assert!(import_known(&g,tmp.path(),&file)?);
            assert!(g.plugins()?.join(if m==67{"Together/CasualtiesMP.dll"}else{"body_sprite_replacer.dll"}).is_file());
            g.mods=packs::list(&g);
            if m==67{
                let patch=root.path().join("BepInEx/patchers/CT_AutoUpdateApplier.dll");
                assert!(patch.is_file());
                packs::toggle(&g,"Together",false)?;
                assert!(!patch.exists());
                g.mods=packs::list(&g);
                packs::toggle(&g,"Together",true)?;
                assert!(patch.is_file());
                g.id="4576510".into();
                assert_eq!(check_version(&g,m,f).is_ok(),f==3031);
                g.id="4576490".into();
                assert_eq!(check_version(&g,m,f).is_ok(),f==4600);
            }else{assert!(crate::skins::installed(&g,"player"))}
            println!("已验证 {}",src.name);
        }
        Ok(())
    }
}
