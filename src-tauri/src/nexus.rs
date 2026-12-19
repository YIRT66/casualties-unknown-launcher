use crate::{games::Game, packs, transfer, Res};
use serde_json::{json,Value};
use std::{io::Read,time::Duration};
use tauri::AppHandle;

const API:&str="https://api.nexusmods.com";
const DOMAIN:&str="scavprototype";

pub fn browse(query:&str, sort:&str, page:u32)->Res<Value> {
    if page>1000 || query.chars().count()>100 {return Err("搜索条件超出范围。".into())}
    let field=match sort {"new"=>"createdAt","updated"=>"updatedAt",_=>"downloads"};
    let name=if query.trim().is_empty(){String::new()} else {
        format!(",name:[{{value:{},op:WILDCARD}}]",serde_json::to_string(query.trim())?)
    };
    let gql=format!(r#"query {{ mods(filter:{{gameDomainName:[{{value:"{DOMAIN}",op:EQUALS}}],adultContent:[{{value:false,op:EQUALS}}]{name}}},sort:{{{field}:{{direction:DESC}}}},count:20,offset:{}) {{ totalCount nodes {{ modId name author summary version downloads endorsements pictureUrl category updatedAt }} }} }}"#,page*20);
    let resp=transfer::client()?.post(format!("{API}/v2/graphql"))
        .header("Content-Type","application/json").header("application-name","CU Launcher")
        .header("application-version",env!("CARGO_PKG_VERSION")).body(json!({"query":gql}).to_string())
        .timeout(Duration::from_secs(12)).send()?.error_for_status()?;
    let data:Value=serde_json::from_reader(resp.take(4*1024*1024))?;
    let result=&data["data"]["mods"];
    if !result["nodes"].is_array() {return Err("Nexus Mods 暂时无法返回目录，请刷新重试。".into())}
    Ok(result.clone())
}

fn graphql(query:&str,key:&str)->Res<Value>{
    let mut req=transfer::client()?.post(format!("{API}/v2/graphql"))
        .header("Content-Type","application/json").header("application-name","CU Launcher")
        .header("application-version",env!("CARGO_PKG_VERSION")).body(json!({"query":query}).to_string())
        .timeout(Duration::from_secs(24));
    if !key.trim().is_empty(){req=req.header("apikey",key.trim());}
    let response=req.send()?;
    if matches!(response.status().as_u16(),401|403){return Err("请检查 Nexus Mods 密钥和账号权限。".into())}
    let v:Value=serde_json::from_reader(response.error_for_status()?.take(6<<20))?;
    if let Some(reason)=v["errors"][0]["message"].as_str(){return Err(format!("Nexus Mods · {reason}").into())}
    Ok(v["data"].clone())
}
pub fn detail(id:u32)->Res<Value>{
    let query=r#"{mod(gameId:8391,modId:MOD_ID){uid description endorsements createdAt modCategory{name} modRequirements{nexusRequirements(count:60){nodes{gameId modId modName notes externalRequirement}}}} modFiles(gameId:8391,modId:MOD_ID){fileId category name version sizeInBytes description date totalDownloads}}"#.replace("MOD_ID",&id.to_string());
    let v=graphql(&query,"")?;
    if v["mod"]["uid"].is_null(){return Err("N 网未返回此模组的详情。".into())}
    Ok(v)
}
pub fn endorse(id:u32,key:&str)->Res<()>{
    if key.trim().is_empty(){return Err("请先连接 Nexus Mods 账号。".into())}
    let uid=(8391u64<<32)+u64::from(id);
    let query=format!(r#"mutation {{createModEndorsement(modUid:"{uid}"){{success}}}}"#);
    if graphql(&query,key)?["createModEndorsement"]["success"]!=true{return Err("未能推荐此模组，请检查账号的下载记录和推荐资格。".into())}
    Ok(())
}
pub fn community(id:u32,tab:&str,open_tab:bool)->Res<String>{
    if !matches!(tab,"posts"|"images"){return Err("未知的 N 网分区。".into())}
    let url=format!("https://www.nexusmods.com/{DOMAIN}/mods/{id}?tab={tab}");
    if open_tab{open::that(url)?;return Ok(String::new())}
    let resp=transfer::client()?.get(url).timeout(Duration::from_secs(12)).send()?;
    if !resp.status().is_success(){return Err("N 网暂未开放此页面的直接读取，可前往原页查看。".into())}
    let mut html=String::new();
    resp.take(5<<20).read_to_string(&mut html)?;
    Ok(html)
}

fn account(path:&str,key:&str)->Res<Value>{
    if key.trim().is_empty() {return Err("请在设置中连接 Nexus Mods。".into())}
    let response=transfer::client()?.get(format!("{API}/v1/games/{DOMAIN}/mods/{path}"))
        .header("apikey",key.trim()).header("application-name","CU Launcher").header("application-version",env!("CARGO_PKG_VERSION"))
        .timeout(Duration::from_secs(25)).send()?;
    match response.status().as_u16(){
        401=>return Err("N 网密钥无效，请在设置中重新填写。".into()),
        403=>return Err("当前 N 网账号没有此文件的直下权限，请通过网页下载并导入。".into()),
        429=>return Err("N 网接口已达到请求上限，请稍后重试。".into()),
        _=>{}
    }
    Ok(serde_json::from_reader(response.error_for_status()?.take(4*1024*1024))?)
}

pub fn files(id:u32,key:&str)->Res<Vec<Value>>{
    let data=account(&format!("{id}/files.json?category=main,update,optional,miscellaneous,old_version"),key)?;
    let rows=data["files"].as_array().ok_or("N 网没有返回文件列表。")?;
    Ok(rows.iter().map(|f|json!({"id":f["file_id"],"name":f["name"],"filename":f["file_name"],"version":f["version"],"bytes":f["size_in_bytes"]})).collect())
}

pub fn install(app:&AppHandle,game:&Game,id:u32,file:u32,key:&str)->Res<()>{
    crate::upstream::check_version(game,id,file)?;
    game.plugins()?;
    let list=files(id,key)?;
    let entry=list.iter().find(|p|p["id"].as_u64()==Some(file as u64)).ok_or("文件列表已更新，请重新选择。")?;
    let filename=entry["filename"].as_str().ok_or("缺少文件名。")?;
    if !filename.to_ascii_lowercase().ends_with(".zip") || !crate::safe_name(filename) {
        return Err("一键安装支持 ZIP 文件。其他格式请从文件页下载后按作者说明操作。".into())
    }
    let links=account(&format!("{id}/files/{file}/download_link.json"),key)?;
    let url=links[0]["URI"].as_str().ok_or("未取得下载链接，请从文件页下载。")?;
    let dir=tempfile::Builder::new().prefix(".cu-nexus-").tempdir_in(game.root()?)?;
    let archive=dir.path().join("nexus.zip");
    transfer::download(&transfer::client()?,Some(app),url,&archive,filename,512*1024*1024,entry["bytes"].as_u64().unwrap_or(0))
        .map_err(|_|"N 网文件下载失败，请检查网络或在文件页手动下载。")?;
    packs::install_zip(game,&archive,dir.path(),filename.trim_end_matches(".zip"))
}

pub fn open_page(id:u32,files:bool)->Res<()>{
    let url=if id==0 {format!("https://www.nexusmods.com/games/{DOMAIN}/mods")} else {
        format!("https://www.nexusmods.com/{DOMAIN}/mods/{id}{}",if files{"?tab=files"}else{""})
    };
    open::that(url)?;
    Ok(())
}

#[cfg(test)]
mod tests{
    #[test]
    #[ignore="在线验证 N 网详情与文件"]
    fn live_detail(){
        let d=super::detail(7).unwrap();
        assert!(d["mod"]["description"].as_str().unwrap().len()>100);
        assert!(d["mod"]["endorsements"].is_number());
        assert!(!d["modFiles"].as_array().unwrap().is_empty());
        assert_eq!(d["mod"]["uid"],((8391u64<<32)+7).to_string());
    }
    #[test]
    #[ignore="在线验证 N 网公开目录"]
    fn live_catalog(){
        for sort in ["hot","updated","new"]{
            let v=super::browse(if sort=="hot" {"core"} else {""},sort,0).unwrap();
            println!("Nexus Mods {sort}: {} results, first={}",v["totalCount"],v["nodes"][0]["name"]);
            assert!(v["totalCount"].as_u64().unwrap()>0);
        }
    }
}
