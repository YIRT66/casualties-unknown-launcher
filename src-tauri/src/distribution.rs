use crate::{Res,bundles,transfer,packs,find,local_dirs,register,safe_name};
use std::{fs,io::Read,path::{Path,PathBuf},time::Duration};
use serde::{Serialize,Deserialize};
use serde_json::{json,Value};
use ring::{digest,signature};
use tauri::AppHandle;

#[derive(Serialize,Deserialize,Clone,Debug,PartialEq)]
#[serde(rename_all="camelCase")]
pub struct Asset{
    pub kind:String,pub id:String,pub name:String,pub version:String,pub sha256:String,
    pub size:u64,pub mod_id:Option<u32>,pub file_id:Option<u32>,pub notes:Option<String>
}
fn settings()->Res<PathBuf>{
    let exe=std::env::current_exe()?;
    Ok(exe.parent().ok_or("无法定位启动器目录。")?.join("server.txt"))
}
fn address(server:&str,config:&str)->Res<(String,Vec<u8>)>{
    let mut lines=config.trim_start_matches('\u{feff}').lines();
    let default=lines.next().unwrap_or("").trim();
    let base=if server.trim().is_empty(){default}else{server.trim()}.trim_end_matches('/');
    if base.is_empty(){return Err("尚未设置分发地址，请将服务器生成的 server.txt 放到启动器旁。".into())}
    let url=reqwest::Url::parse(base)?;
    if !matches!(url.scheme(),"http"|"https") || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() || url.host_str().is_none(){return Err("请输入有效的 HTTP 或 HTTPS 服务器地址。".into())}
    let key=hex::decode(lines.next().unwrap_or("").trim()).unwrap_or_default();
    if key.len()!=32{return Err("server.txt 缺少服务器签名公钥，请复制服务器生成的完整文件。".into())}
    Ok((base.to_string(),key))
}
pub(crate) fn translation_server()->Res<String>{
    let config=fs::read_to_string(settings()?).map_err(|_|"本机不支持微软离线翻译，且未配置翻译服务器，请切换到 MyMemory。")?;
    let (url,_)=address("",&config)?;
    let parsed=reqwest::Url::parse(&url)?;
    if parsed.scheme()!="https" && !matches!(parsed.host_str(),Some("127.0.0.1"|"localhost")){
        return Err("微软翻译服务器需要 HTTPS 地址。".into())
    }
    Ok(url)
}
pub(crate) fn client()->Res<reqwest::blocking::Client>{
    Ok(reqwest::blocking::Client::builder().connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(600))
        .redirect(reqwest::redirect::Policy::none()).build()?)
}
fn verify(data:&Value,key:&[u8])->Res<Vec<Asset>>{
    let payload=data["payload"].as_str().ok_or("服务器清单格式错误。")?;
    let sig=hex::decode(data["signature"].as_str().unwrap_or_default())?;
    signature::UnparsedPublicKey::new(&signature::ED25519,key).verify(payload.as_bytes(),&sig).map_err(|_|"服务器签名校验失败，已停止下载。")?;
    let v:Value=serde_json::from_str(payload)?;
    if v["schema"]!=1{return Err("请升级启动器后重新连接分发服务。".into())}
    let assets:Vec<Asset>=serde_json::from_value(v["assets"].clone())?;
    for a in &assets{
        if !safe_name(&a.id) || !a.id.bytes().all(|x|x.is_ascii_alphanumeric() || b"-_.".contains(&x)) || a.sha256.len()!=64 || a.size==0 || a.size>2u64<<30{
            return Err("服务器提供了无效文件记录。".into())
        }
    }
    Ok(assets)
}
pub(crate) fn catalog(server:&str)->Res<(String,Vec<Asset>)>{
    let config=fs::read_to_string(settings()?).unwrap_or_default();
    let (url,key)=address(server,&config)?;
    fetch(&url,&key)
}
fn fetch(url:&str,key:&[u8])->Res<(String,Vec<Asset>)>{
    let r=client()?.get(format!("{url}/v1/manifest")).timeout(Duration::from_secs(15)).send()?.error_for_status()?;
    let v:Value=serde_json::from_reader(r.take(6<<20))?;
    Ok((url.to_string(),verify(&v,key)?))
}
pub fn feed(server:&str)->Res<Value>{
    let (url,assets)=catalog(server)?;
    Ok(json!({"url":url,"assets":assets}))
}
pub(crate) fn checksum(path:&Path)->Res<String>{
    let mut reader=fs::File::open(path)?;
    let mut ctx=digest::Context::new(&digest::SHA256);
    let mut buf=[0;65536];
    loop{let n=reader.read(&mut buf)?;if n==0{break}ctx.update(&buf[..n])}
    Ok(hex::encode(ctx.finish()))
}
pub(crate) fn get(url:&str,a:&Asset,path:&Path,app:Option<&AppHandle>)->Res<()>{
    transfer::download(&client()?,app,&format!("{url}/v1/files/{}",a.id),path,&a.name,a.size,a.size)?;
    if checksum(path)?!=a.sha256{return Err("文件 SHA-256 校验失败，未安装。".into())}
    Ok(())
}
pub fn install(app:&AppHandle,id:&str,asset:&Asset,server:&str)->Res<Option<String>>{
    let (url,assets)=catalog(server)?;
    let a=assets.iter().find(|a|*a==asset).ok_or("服务器清单已更新，请刷新后重试。")?;
    let parent=match a.kind.as_str(){
        "game"|"client"=>{
            let Some(p)=rfd::FileDialog::new().set_title("选择保存位置（不会覆盖同名文件）").pick_folder() else{return Ok(None)};
            p
        },
        "mod"|"cml"=>{
            let game=find(app,id)?;
            if let (Some(m),Some(f))=(a.mod_id,a.file_id){crate::upstream::check_version(&game,m,f)?}
            game.root()?.to_owned()
        },
        _=>return Err("未知的资源类型。".into())
    };
    let stage=tempfile::Builder::new().prefix(".cu-asset-").tempdir_in(&parent)?;
    let file=stage.path().join("download.zip");
    get(&url,a,&file,Some(app))?;
    match a.kind.as_str(){
        "client"=>{
            let dst=parent.join(format!("CU-Launcher-{}.zip",a.version));
            if !safe_name(&a.version) || dst.try_exists()?{return Err("已有同名文件或版本名称无效。".into())}
            fs::rename(file,dst)?;
            let _=open::that(parent);
        }
        "game"=>{
            let dest=parent.join(&a.id);
            transfer::install_archive(&file,stage.path(),&dest)?;
            return register(app,&mut local_dirs(app)?,dest)
        }
        "mod"=>{
            let game=find(app,id)?;
            game.plugins()?;
            if !crate::upstream::import_known(&game,stage.path(),&file)?{
                packs::install_zip(&game,&file,stage.path(),&a.id)?;
            }
        }
        "cml"=>bundles::cml(&find(app,id)?,&file)?,
        _=>unreachable!()
    }
    Ok(Some(a.id.clone()))
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn rejects_wrong_signature(){
        let v=json!({"payload":"{}","signature":"00".repeat(64)});
        assert!(verify(&v,&[0;32]).is_err());
        assert!(address("file:///bad","").is_err());
    }
    #[test]
    #[ignore="本地服务器联调"]
    fn local_feed(){
        let Ok(path)=std::env::var("CU_TEST_FEED") else{return};
        let (url,key)=address("http://127.0.0.1:18976",&fs::read_to_string(path).unwrap()).unwrap();
        let (_,assets)=fetch(&url,&key).unwrap();
        let file=assets.iter().find(|a|a.kind=="cml").unwrap();
        let temp=tempfile::tempdir().unwrap();
        get(&url,file,&temp.path().join("test.zip"),None).unwrap();
        println!("已验证签名清单和 CML 下载，大小 {}",file.size);
    }
}
