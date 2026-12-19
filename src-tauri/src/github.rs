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
            if r["prerelease"]==true || !v.pre.is_empty(){return None}
            Some((v,tag,r))
        }).max_by(|a,b|a.0.cmp_precedence(&b.0));
    let Some((v,tag,r))=latest else{return Ok(None)};
    Ok(Some(release_info(r,repo,tag,&v)?))
}
// 单独校验指定的历史发行包时不套用自动更新的稳定版筛选条件。
fn release_info(r:&Value,repo:&str,tag:&str,v:&Version)->Res<Value>{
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
    Ok(out)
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
const ORIGINAL:&str="YIRT66/casualties-unknown-launcher";
fn official_exe(tag:&str)->Res<Option<String>>{
    let cli=transfer::client()?;
    let r=cli.get(format!("https://api.github.com/repos/{ORIGINAL}/releases/tags/{tag}"))
        .timeout(Duration::from_secs(12)).send()?;
    if r.status().as_u16()==404{return Ok(None)}
    if matches!(r.status().as_u16(),403|429){
        // 首版的 ZIP 摘要已经通过 GitHub 下载回读校验，限流时可用同一份固定记录。
        if tag=="v0.1.0"{return read_exe(&cli,"https://github.com/YIRT66/casualties-unknown-launcher/releases/download/v0.1.0/CU-Launcher-Windows-x64.zip",7343736,"136305f6dfb8c7890fd6dacebfd03a570420796943c5ad84147317f045497d09")}
        return Err("GitHub 暂时限制请求，请稍后重试。".into())
    }
    let d:Value=serde_json::from_reader(r.error_for_status()?.take(2<<20))?;
    if d["tag_name"]!=tag || d["draft"]!=false{return Err("GitHub 版本标记不符。".into())}
    let assets=d["assets"].as_array().ok_or("发布文件不可用。")?;
    if let Some(a)=assets.iter().find(|a|a["name"]=="SHA256SUMS.txt"){
        let size=a["size"].as_u64().filter(|n|(1..=8192).contains(n)).ok_or("校验文件大小无效。")?;
        let tmp=tempfile::tempdir()?;
        let path=tmp.path().join("sha.txt");
        transfer::download(&cli,None,&format!("https://github.com/{ORIGINAL}/releases/download/{tag}/SHA256SUMS.txt"),&path,"检查发行记录",8192,size)?;
        if a["digest"]!=format!("sha256:{}",checksum(&path)?){return Err("GitHub 校验清单不匹配。".into())}
        let text=std::fs::read_to_string(path)?;
        let sha=text.lines().filter_map(|s|s.split_once("  ")).find(|(_,name)|*name=="未知伤亡启动器.exe")
            .map(|(hash,_)|hash).filter(|s|s.len()==64&&s.bytes().all(|b|b.is_ascii_hexdigit())).ok_or("缺少原版程序校验值。")?;
        return Ok(Some(sha.to_ascii_lowercase()))
    }
    // 首版没有单独的校验清单，先核对 GitHub 提供的 ZIP 摘要，再读取其中的主程序。
    let entry=release_info(&d,ORIGINAL,tag,&Version::parse(tag.trim_start_matches('v'))?)?;
    let url=entry["url"].as_str().ok_or("没有可验证的 Windows 发行文件。")?;
    read_exe(&cli,url,entry["size"].as_u64().unwrap_or(0),entry["sha"].as_str().ok_or("缺少校验值。")?)
}
fn read_exe(cli:&reqwest::blocking::Client,url:&str,size:u64,expected:&str)->Res<Option<String>>{
    let tmp=tempfile::tempdir()?;
    let path=tmp.path().join("original.zip");
    transfer::download(cli,None,url,&path,"检查原版文件",256<<20,size)?;
    if expected!=checksum(&path)?{return Err("原版 ZIP 校验失败。".into())}
    let mut zip=zip::ZipArchive::new(std::fs::File::open(path)?)?;
    let mut exe=zip.by_name("未知伤亡启动器.exe")?;
    if exe.size()>128<<20{return Err("原版程序大小异常。".into())}
    let mut bytes=Vec::new();
    exe.read_to_end(&mut bytes)?;
    Ok(Some(hex::encode(ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref())))
}
fn origin()->Res<Value>{
    let exe=std::env::current_exe()?;
    let local=checksum(&exe)?;
    let tag=concat!("v",env!("CARGO_PKG_VERSION"));
    let state=if repo().as_deref().ok()!=Some(ORIGINAL){"fork"}
        else if exe.file_name().is_some_and(|n|n=="CU-Dev.exe"){"dev"}
        else{match official_exe(tag){Ok(None)=>"unpublished",Ok(Some(hash)) if hash==local=>"verified",Ok(Some(_))=>"modified",Err(e) if e.to_string().contains("限制请求")=>"limited",Err(_)=>"offline"}};
    Ok(json!({"status":state,"sha":local}))
}
pub fn action(app:&AppHandle,op:&str,tag:Option<String>)->Res<Value>{
    if op=="origin"{return origin()}
    if op=="author"{open::that("https://github.com/YIRT66")?;return Ok(Value::Null)}
    let repo=repo()?;
    match op{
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
    #[ignore="联网校验 GitHub 首版发布文件"]
    fn original_release()->Res<()>{
        assert_eq!(official_exe("v0.1.0")?.as_deref(),Some("39b3611152ceaaa2c62f84acb5bf605527524a45087c718ce3d628b2973f0af6"));Ok(())
    }
    #[test]
    fn release_selection()->Res<()>{
        let list=json!([{"draft":true,"tag_name":"v9.0.0"},{"draft":false,"tag_name":"v0.1.0"},
          {"draft":false,"tag_name":"v0.4.0","prerelease":true},
          {"draft":false,"tag_name":"v0.3.0-beta.1","prerelease":false},
          {"draft":false,"tag_name":"v0.2.0","prerelease":false,"assets":[
          {"name":"CU-Server-Windows-x64.zip","size":8},{"name":"CU-Launcher-Windows-x64.zip","size":7300,"digest":format!("sha256:{}","a".repeat(64)),"browser_download_url":"https://example.invalid/file"}]}]);
        let r=choose(&list,"example/test")?.unwrap();
        assert_eq!(r["version"],"0.2.0");
        assert_eq!(r["url"],"https://github.com/example/test/releases/download/v0.2.0/CU-Launcher-Windows-x64.zip");
        assert_eq!(r["newer"],true);
        assert!(choose(&json!([]),"example/test")?.is_none());
        assert!(choose(&json!([list[0],list[2],list[3]]),"example/test")?.is_none());
        assert_eq!(choose(&json!([list[1]]),"example/test")?.unwrap()["newer"],false);
        Ok(())
    }
}
