use crate::{games, safe_name, Res};
use reqwest::blocking::Client;
use std::{fs::{self,File}, io::{Read, Write}, path::{Path,PathBuf}, time::{Duration,Instant}};
use tauri::{AppHandle, Emitter};
use serde::Serialize;

#[derive(Clone,Serialize)]
struct Progress<'a>{label:&'a str,done:u64,total:u64}

pub fn client() -> Res<Client> {
    static SHARED:std::sync::OnceLock<Client>=std::sync::OnceLock::new();
    if let Some(client)=SHARED.get(){return Ok(client.clone())}
    let client=Client::builder().https_only(true).user_agent(concat!("CULauncher/",env!("CARGO_PKG_VERSION")," (Windows)"))
        .connect_timeout(Duration::from_secs(15)).timeout(Duration::from_secs(360))
        .redirect(reqwest::redirect::Policy::limited(5)).build()?;
    let _=SHARED.set(client.clone());
    Ok(client)
}

// 只在 GET 尚未收到响应时重试一次。权限、限流、内容及校验错误直接交给调用方。
pub fn get(client:&Client,url:&str)->reqwest::Result<reqwest::blocking::Response>{
    match client.get(url).send(){
        Err(e) if e.is_connect() || e.is_timeout()=>{
            std::thread::sleep(Duration::from_millis(550));
            client.get(url).send()
        }
        result=>result
    }
}
pub fn download(client:&Client,app:Option<&AppHandle>,url:&str,out:&Path,label:&str,max:u64,expected:u64) -> Res<()> {
    let mut resp=get(client,url)?.error_for_status()?;
    let total=resp.content_length().unwrap_or(expected);
    if total>max {return Err("下载文件超过允许的大小。".into())}
    let mut data=File::create_new(out)?;
    let mut buf=[0;65536];
    let mut done=0;
    let mut last=Instant::now();
    loop {
        let n=resp.read(&mut buf)?;
        if n==0 {break}
        done+=n as u64;
        if done>max {return Err("下载文件超过允许的大小。".into())}
        data.write_all(&buf[..n])?;
        if last.elapsed().as_millis()>=100 || done==total {
            if let Some(handle)=app {let _=handle.emit("transfer",Progress{label,done,total});}
            last=Instant::now();
        }
    }
    if done==0 || (total!=0 && done!=total) || (expected!=0 && done!=expected) {
        return Err("下载大小与清单不符，请刷新后重试。".into())
    }
    Ok(())
}

#[derive(PartialEq,Copy,Clone)]
pub enum Kind { Game, Plugin, Loader, Check }

// 每次操作都在独立暂存目录进行，严禁归档路径逸出、链接、重名文件和无限解压。
pub fn unpack(file:&Path, dest:&Path, kind:Kind) -> Res<()> {
    let mut zip=zip::ZipArchive::new(File::open(file)?)?;
    let mut budget:u64=if kind==Kind::Game {5*1024*1024*1024} else {512*1024*1024};
    if zip.len()>20000 {return Err("压缩包内的文件过多。".into())}
    let mut plugin=false;
    for i in 0..zip.len() {
        let mut entry=zip.by_index(i)?;
        let name=entry.name().replace('\\',"/");
        let segments:Vec<&str>=name.trim_end_matches('/').split('/').collect();
        if segments.iter().any(|part| !safe_name(part)) || entry.is_symlink() {
            return Err("压缩包里包含不安全的文件名或链接。".into())
        }
        if entry.is_dir() {continue}
        let mut rel=PathBuf::from(&name);
        let lower=name.to_lowercase();
        if kind==Kind::Loader {
            let Ok(sub)=rel.strip_prefix("BepInExPack") else {continue};
            if !(sub.starts_with("BepInEx/core") || sub.starts_with("BepInEx/config") ||
              matches!(sub.to_str(), Some("winhttp.dll"|"doorstop_config.ini"|".doorstop_version"))) {continue}
            rel=sub.to_owned();
        } else if kind==Kind::Plugin || kind==Kind::Check {
            if lower.ends_with(".dll") || lower.ends_with("mod.json") {plugin=true}
            if kind==Kind::Plugin {
                if segments.iter().any(|s| ["patchers","core","monomod"].iter().any(|key|s.eq_ignore_ascii_case(key))) ||
                    lower.ends_with("winhttp.dll") || lower.ends_with(".exe") {
                    return Err("该包包含独立程序或预加载器，需要按作者说明手动安装。".into())
                }
                if let Some(pos)=segments.iter().position(|s|s.eq_ignore_ascii_case("plugins")) {
                    rel=segments[pos+1..].iter().collect();
                }
            }
        }
        if entry.size()>budget {return Err("压缩包解压后过大。".into())}
        let mut sink:Box<dyn Write>=if kind==Kind::Check {Box::new(std::io::sink())} else {
            let target=dest.join(&rel);
            fs::create_dir_all(target.parent().ok_or("无效的解压目录。")?)?;
            Box::new(File::create_new(target)?)
        };
        let size=std::io::copy(&mut (&mut entry).take(budget+1),&mut sink)?;
        if size>budget || size!=entry.size() {return Err("压缩包内容不完整。".into())}
        budget-=size;
    }
    if matches!(kind,Kind::Plugin|Kind::Check) && !plugin {
        return Err("此压缩包没有可识别的插件，请查看作者的安装说明。".into())
    }
    Ok(())
}

pub fn install_game(app:&AppHandle,url:Option<String>,name:&str) -> Res<Option<PathBuf>> {
    if !safe_name(name) || name.len()>120 {return Err("请填写有效的版本名称。".into())}
    let local=if url.is_none(){
        let Some(file)=rfd::FileDialog::new().set_title("选择独立游戏 ZIP 包").add_filter("ZIP",&["zip"]).pick_file() else {return Ok(None)};
        Some(file)
    } else {None};
    let Some(parent)=rfd::FileDialog::new().set_title("选择版本安装位置（将创建同名子目录）").pick_folder() else {return Ok(None)};
    let target=parent.join(name);
    if target.exists() {return Err("目标位置已存在同名文件夹，请更换名称。".into())}
    let stage=tempfile::Builder::new().prefix(".cu-install-").tempdir_in(&parent)?;
    let package=match local {
        Some(p)=>p,
        None=>{
            let url=reqwest::Url::parse(url.as_deref().unwrap_or(""))?;
            if url.scheme()!="https" || !url.username().is_empty() || url.password().is_some() {
                return Err("只支持 HTTPS 游戏包直链。".into())
            }
            let zip=stage.path().join("game.zip");
            download(&client()?,Some(app),url.as_str(),&zip,name,2*1024*1024*1024,0)?;
            zip
        }
    };
    install_archive(&package,stage.path(),&target)?;
    Ok(Some(target))
}
pub fn install_archive(package:&Path,stage:&Path,target:&Path)->Res<()>{
    if target.try_exists()?{return Err("此位置已经有同名版本。".into())}
    let dir=stage.join("game");
    fs::create_dir(&dir)?;
    unpack(&package,&dir,Kind::Game)?;
    let source=if games::is_game(&dir) {dir} else {
        let mut roots=fs::read_dir(&dir)?.flatten().map(|e|e.path()).filter(|p|games::is_game(p));
        let root=roots.next().ok_or("未找到完整的《未知伤亡》游戏文件。")?;
        if roots.next().is_some() {return Err("包里有多个版本，请分别导入。".into())}
        root
    };
    fs::rename(source,target)?;
    Ok(())
}
