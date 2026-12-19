use crate::{Res,transfer,distribution::checksum};
use serde_json::{json,Value};
use semver::Version;
use std::{io::Read,time::Duration};
use tauri::AppHandle;

fn repo()->Res<String>{
    let value=include_str!("../../github.txt").trim();
    let path=value.trim_end_matches('/').trim_start_matches("https://github.com/");
    let (user,name)=path.split_once('/').ok_or("更新仓库将在首次发布时启用。")?;
    if [user,name].iter().any(|s|s.is_empty()||s.len()>100||s.starts_with('.')||!s.bytes().all(|b|b.is_ascii_alphanumeric()||b"-_.".contains(&b))){
        return Err("GitHub 仓库路径无效。".into())
    }
    Ok(path.to_string())
}
fn choose(data:&Value,repo:&str)->Res<Option<Value>>{
    let latest=data.as_array().ok_or("GitHub 发行列表格式有误。")?.iter()
        .filter(|r|r["draft"]==false)
        .filter_map(|r|{
            let tag=r["tag_name"].as_str()?;
            let v=Version::parse(tag.trim_start_matches('v')).ok()?;
            Some((v,tag,r))
        }).max_by(|a,b|a.0.cmp_precedence(&b.0));
    let Some((v,tag,r))=latest else{return Ok(None)};
    let mut out=json!({"version":v.to_string(),"tag":tag,"newer":v.cmp_precedence(&Version::parse(env!("CARGO_PKG_VERSION"))?).is_gt(),
        "notes":r["body"].as_str().unwrap_or("").chars().take(1200).collect::<String>(),"size":0});
    for a in r["assets"].as_array().into_iter().flatten(){
        let name=a["name"].as_str().unwrap_or("");
        if name!="CU-Launcher-Windows-x64.zip" && name!="未知伤亡启动器-Windows-x64.zip" && name!=format!("CU-Launcher-{v}-Windows-x64.zip"){continue}
        let sha=a["digest"].as_str().unwrap_or("").strip_prefix("sha256:").unwrap_or("");
        if sha.len()!=64 || !sha.bytes().all(|b|b.is_ascii_hexdigit()){continue}
        let size=a["size"].as_u64().unwrap_or(0);
        if !(1..=256<<20).contains(&size){continue}
        out["sha"]=json!(sha.to_lowercase());
        out["size"]=json!(size);
        out["url"]=json!(format!("https://github.com/{repo}/releases/download/{tag}/{name}"));
        break
    }
    Ok(Some(out))
}
fn latest(repo:&str)->Res<Option<Value>>{
    let url=format!("https://api.github.com/repos/{repo}/releases?per_page=30");
    let resp=transfer::client()?.get(url).timeout(Duration::from_secs(15)).header("Accept","application/vnd.github+json").send()?;
    match resp.status().as_u16(){
        404=>return Err("GitHub 更新仓库目前未公开，请等待首次发布。".into()),
        403|429=>return Err("GitHub 暂时限制请求，请稍后再试。".into()),
        _=>{}
    }
    let data:Value=serde_json::from_reader(resp.error_for_status()?.take(6<<20))?;
    choose(&data,repo)
}
pub fn action(app:&AppHandle,op:&str,tag:Option<String>)->Res<Value>{
    let repo=repo()?;
    let owner=repo.split('/').next().unwrap();
    match op{
        "author"=>{open::that(format!("https://github.com/{owner}"))?;Ok(Value::Null)}
        "releases"=>{open::that(format!("https://github.com/{repo}/releases"))?;Ok(Value::Null)}
        "check"=>Ok(latest(&repo)?.unwrap_or(Value::Null)),
        "download"=>{
            let entry=latest(&repo)?.ok_or("GitHub 尚未发布版本。")?;
            if tag.as_deref()!=entry["tag"].as_str() || entry["newer"]!=true{return Err("发行版本已变化，请重新检查。".into())}
            let url=entry["url"].as_str().ok_or("此发行版没有带校验值的 Windows 客户端，请前往发布页。")?;
            let size=entry["size"].as_u64().unwrap_or(0);
            let Some(dir)=rfd::FileDialog::new().set_title("保存 GitHub 更新包").pick_folder() else{return Ok(Value::Null)};
            let file=dir.join(format!("CU-Launcher-{}.zip",entry["version"].as_str().unwrap()));
            if file.try_exists()?{return Err("已有同名安装包，未覆盖。".into())}
            let tmp=tempfile::tempdir_in(&dir)?;
            let path=tmp.path().join("update.zip");
            transfer::download(&transfer::client()?,Some(app),url,&path,"GitHub · 启动器更新",size,size)?;
            if entry["sha"]!=checksum(&path)?{return Err("GitHub 更新包校验失败，文件未保存。".into())}
            std::fs::rename(path,&file)?;
            let _=open::that(&dir);
            Ok(json!(file))
        }
        _=>Err("未知 GitHub 操作。".into())
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn release_selection()->Res<()>{
        let list=json!([{"draft":true,"tag_name":"v9.0.0"},{"draft":false,"tag_name":"v0.1.0"},
          {"draft":false,"tag_name":"v0.2.0-beta.1","prerelease":true,"assets":[
          {"name":"CU-Server-Windows-x64.zip","size":8},{"name":"CU-Launcher-Windows-x64.zip","size":7300,"digest":format!("sha256:{}","a".repeat(64)),"browser_download_url":"https://example.invalid/file"}]}]);
        let r=choose(&list,"example/test")?.unwrap();
        assert_eq!(r["version"],"0.2.0-beta.1");
        assert_eq!(r["url"],"https://github.com/example/test/releases/download/v0.2.0-beta.1/CU-Launcher-Windows-x64.zip");
        assert_eq!(r["newer"],true);
        assert!(choose(&json!([]),"example/test")?.is_none());
        assert_eq!(choose(&json!([list[1]]),"example/test")?.unwrap()["newer"],false);
        Ok(())
    }
}
