use crate::{distribution::{self,Asset},games,register,local_dirs,safe_name,transfer,Res};
use serde::Deserialize;
use serde_json::{json,Value};
use std::{fs,io::Read,path::Path,time::Duration};
use tauri::AppHandle;

pub fn news()->Res<Value>{
    // 正式版和试玩版共用发行方的公告页。
    let response=transfer::client()?.get("https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=4576490&count=100&maxlength=0&feeds=steam_community_announcements")
        .timeout(Duration::from_secs(12)).send()?.error_for_status()?;
    let data:Value=serde_json::from_reader(response.take(6<<20))?;
    let entries=data["appnews"]["newsitems"].as_array().ok_or("未能读取 Steam 公告。")?;
    let notes:Vec<_>=entries.iter().filter_map(|n|{
        let title=n["title"].as_str()?;
        let lower=title.to_lowercase();
        if !["patch","changelog","demo","hotfix","update ","release "].iter().any(|s|lower.contains(s)){return None}
        Some(json!({"title":title,"date":n["date"].as_u64()?,"text":n["contents"].as_str()?.chars().take(24000).collect::<String>()}))
    }).collect();
    Ok(json!(notes))
}

#[derive(Deserialize)]
pub struct Request{ name:String,url:Option<String>,asset:Option<Asset> }
fn install_one(app:Option<&AppHandle>,parent:&Path,request:&Request,feed:Option<&(String,Vec<Asset>)>)->Res<Value>{
    let name=request.name.trim();
    if !safe_name(name)||name.len()>120{return Err("版本名称无效。".into())}
    let target=parent.join(name);
    if target.try_exists()?{return Err("同名目录已存在，请修改名称。".into())}
    let stage=tempfile::Builder::new().prefix(".cu-install-").tempdir_in(parent)?;
    let zip=stage.path().join("game.zip");
    let meta=if let Some(asset)=&request.asset{
        let (url,all)=feed.ok_or("未连接分发服务。")?;
        let a=all.iter().find(|a|a.kind=="game" && *a==asset).ok_or("版本库已更新，请刷新后重试。")?;
        distribution::get(url,a,&zip,app)?;
        json!({"version":a.version,"notes":a.notes,"name":a.name})
    }else{
        let url=reqwest::Url::parse(request.url.as_deref().ok_or("未填写下载地址。")?)?;
        if url.scheme()!="https"||!url.username().is_empty()||url.password().is_some(){return Err("请使用 HTTPS 游戏包直链。".into())}
        transfer::download(&transfer::client()?,app,url.as_str(),&zip,name,2<<30,0)?;
        json!({"name":name})
    };
    transfer::install_archive(&zip,stage.path(),&target)?;
    Ok(json!({"name":name,"meta":meta}))
}
pub fn batch(app:&AppHandle,requests:Vec<Request>,server:&str)->Res<Vec<Value>>{
    if requests.is_empty()||requests.len()>24{return Err("每批可选择 1 到 24 个游戏版本。".into())}
    let Some(parent)=rfd::FileDialog::new().set_title("选择版本库位置，每个版本都将创建独立文件夹").pick_folder() else{return Ok(vec![])};
    let feed=if requests.iter().any(|r|r.asset.is_some()){Some(distribution::catalog(server)?)}else{None};
    let mut results=vec![];
    for request in requests{
        let result=install_one(Some(app),&parent,&request,feed.as_ref()).and_then(|mut v|{
            let mut dirs=local_dirs(app)?;
            v["id"]=json!(register(app,&mut dirs,parent.join(request.name.trim()))?);
            Ok(v)
        });
        match result{
            Ok(v)=>results.push(v),
            Err(err)=>{let reason=err.downcast_ref::<reqwest::Error>().map(|e|format!("下载失败 {}",e.status().map(|v|v.to_string()).unwrap_or_default())).unwrap_or_else(||err.to_string());
                results.push(json!({"name":request.name,"error":reason}))}
        }
    }
    Ok(results)
}
pub fn duplicate(app:&AppHandle,id:&str,name:&str)->Res<Option<String>>{
    games::check_stopped()?;
    let game=crate::find(app,id)?;
    let root=game.root()?;
    if !safe_name(name)||name.len()>120{return Err("请填写有效的版本名称。".into())}
    let Some(parent)=rfd::FileDialog::new().set_title("选择新版本的保存位置").pick_folder() else{return Ok(None)};
    if parent.canonicalize()?.starts_with(root.canonicalize()?){return Err("请选择原游戏目录之外的位置。".into())}
    let dest=parent.join(name);
    if dest.try_exists()?{return Err("已有同名版本，未覆盖。".into())}
    let tmp=tempfile::tempdir_in(&parent)?;
    let copy=tmp.path().join("game");
    fs::create_dir(&copy)?;
    let mut left=5u64<<30;
    for part in crate::portable::runtime(&game){
        let p=root.join(part);
        if !p.try_exists()?{continue}
        crate::library::safe_path(root,&p)?;
        let to=copy.join(part);
        if let Some(parent)=to.parent(){fs::create_dir_all(parent)?}
        if p.is_dir(){crate::saves::copy_tree(&p,&to,25,&mut left)?;}
        else{left=left.checked_sub(p.metadata()?.len()).ok_or("版本过大。")?;fs::copy(p,to)?;}
    }
    if !games::is_game(&copy){return Err("游戏文件不完整。".into())}
    fs::rename(copy,&dest)?;
    register(app,&mut local_dirs(app)?,dest)
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn two_downloads_do_not_overlap()->Res<()>{
        use std::{io::{Cursor,Write},net::TcpListener};
        let listener=TcpListener::bind("127.0.0.1:0")?;
        let base=format!("http://{}",listener.local_addr()?);
        let mut archives=vec![];
        let mut items=vec![];
        for v in ["1.0","2.0"]{
            let mut zip=zip::ZipWriter::new(Cursor::new(Vec::<u8>::new()));
            for path in ["CasualtiesUnknown.exe","UnityPlayer.dll","CasualtiesUnknown_Data/level0"]{
                zip.start_file(path,zip::write::SimpleFileOptions::default())?;
                zip.write_all(v.as_bytes())?;
            }
            let data=zip.finish()?.into_inner();
            let digest=ring::digest::digest(&ring::digest::SHA256,&data);
            items.push(Asset{kind:"game".into(),id:format!("game-{v}"),version:v.into(),name:v.into(),size:data.len() as u64,
                sha256:hex::encode(digest.as_ref()),mod_id:None,file_id:None,notes:Some(format!("说明 {v}"))});
            archives.push(data);
        }
        let server=std::thread::spawn(move||{
            for data in archives{
                let (mut stream,_)=listener.accept().unwrap();
                let mut buf=[0;4096];
                let _=stream.read(&mut buf).unwrap();
                write!(stream,"HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",data.len()).unwrap();
                stream.write_all(&data).unwrap();
            }
        });
        let tmp=tempfile::tempdir()?;
        let feed=(base,items);
        for a in &feed.1{
            let req=Request{name:a.id.clone(),url:None,asset:Some(a.clone())};
            let result=install_one(None,tmp.path(),&req,Some(&feed))?;
            assert_eq!(result["meta"]["notes"],format!("说明 {}",a.version));
            assert!(install_one(None,tmp.path(),&req,Some(&feed)).is_err());
        }
        server.join().unwrap();
        for a in &feed.1{assert_eq!(fs::read_to_string(tmp.path().join(&a.id).join("CasualtiesUnknown.exe"))?,a.version)}
        Ok(())
    }
    #[test]
    #[ignore="在线验证 Steam 发行公告"]
    fn steam_news(){let n=super::news().unwrap();assert!(n.as_array().unwrap().iter().any(|r|r["title"].as_str().unwrap().contains("1.0.2")))}
}
