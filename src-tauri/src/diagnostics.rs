use crate::{games::{self,Game}, library, Res};
use std::{fs,io::{Read,Seek,SeekFrom,Write},path::{Path,PathBuf},sync::LazyLock,time::{Duration,SystemTime,UNIX_EPOCH}};
use serde_json::{json,Value};
use tauri::{AppHandle,Manager,Emitter};
use regex::Regex;
use windows_sys::Win32::{Foundation::{CloseHandle,WAIT_OBJECT_0},System::Threading::*};

fn now()->u64{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()}
fn history_file(app:&AppHandle,id:&str)->Res<PathBuf>{
    if !crate::safe_name(id){return Err("无效的版本编号。".into())}
    Ok(app.path().app_local_data_dir()?.join("diagnostics").join(format!("{id}.json")))
}
fn history(app:&AppHandle,id:&str)->Vec<Value>{
    history_file(app,id).ok().and_then(|p|library::read(&p,64*1024).ok()).and_then(|s|serde_json::from_str(&s).ok()).unwrap_or_default()
}
fn log_run(app:&AppHandle,id:&str,run:Value){
    static LOCK:std::sync::Mutex<()>=std::sync::Mutex::new(());
    if let Ok(_guard)=LOCK.lock(){
        if let Ok(p)=history_file(app,id){
            let mut all=history(app,id);
            all.retain(|s|s["run"]!=run["run"]);
            all.push(run.clone());
            all.sort_by_key(|r|std::cmp::Reverse(r["run"].as_u64()));
            all.truncate(8);
            if fs::create_dir_all(p.parent().unwrap()).is_ok(){let _=library::write_atomic(&p,&json!(all).to_string());}
        }
    }
    let _=app.emit("game-result",run);
}

// Steam 启动时只跟踪路径与所选版本完全匹配的游戏进程。启动器不控制进程。
fn wait_steam(exe:&Path,started:impl FnOnce())->Option<u32>{
    let expected=exe.canonicalize().ok()?;
    for _ in 0..240{
        if let Some(pid)=games::running_pid().ok().flatten(){
            unsafe{
                let h=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|PROCESS_SYNCHRONIZE,0,pid);
                if !h.is_null(){
                    let mut name=vec![0u16;32768];
                    let mut len=name.len() as u32;
                    let matches=QueryFullProcessImageNameW(h,0,name.as_mut_ptr(),&mut len)!=0 &&
                        PathBuf::from(String::from_utf16_lossy(&name[..len as usize])).canonicalize().ok().as_ref()==Some(&expected);
                    if matches{
                        started();
                        let mut code=0;
                        let ok=WaitForSingleObject(h,INFINITE)==WAIT_OBJECT_0 && GetExitCodeProcess(h,&mut code)!=0;
                        CloseHandle(h);
                        return ok.then_some(code)
                    }
                    CloseHandle(h);
                }
            }
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    None
}
fn result(code:Option<u32>)->(&'static str,String){
    match code{
        Some(0)=>("ok","游戏正常退出".into()),
        Some(n)=>("abnormal",format!("游戏异常退出，退出码 0x{n:08X}")),
        None=>("unknown","未取得游戏退出码。Steam 可能还在更新或等待确认。".into())
    }
}
pub fn launch(app:&AppHandle,game:&Game,opts:games::Options)->Res<()>{
    games::check_stopped()?;
    let exe=game.root()?.join(games::GAME_EXE);
    let id=game.id.clone();
    let start=now();
    let run=SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
    let child=match games::launch(game,opts){
        Ok(c)=>c,
        Err(e)=>{
            log_run(app,&id,json!({"id":id,"run":run,"time":start,"state":"failed","text":clean(&e.to_string()),"mode":"启动失败"}));
            return Err(e)
        }
    };
    let mode=if child.is_some(){"独立启动"}else{"Steam"};
    let app=app.clone();
    let record=move |state:&str,text:&str,elapsed:u64|{
        log_run(&app,&id,json!({"id":id,"run":run,"time":start,"mode":mode,"state":state,"text":text,"seconds":elapsed}));
    };
    record("pending","已发送启动请求",0);
    std::thread::spawn(move||{
        let mut began=None;
        let mut started=||{began=Some(now());record("running","正在运行",0)};
        let code=if let Some(mut process)=child{
            started();
            process.wait().ok().and_then(|s|s.code()).map(|c|c as u32)
        }else{wait_steam(&exe,started)};
        let (state,msg)=result(code);
        record(state,&msg,began.map_or(0,|t|now().saturating_sub(t)));
    });
    Ok(())
}

static OMIT:LazyLock<Regex>=LazyLock::new(||Regex::new(r"(?i)password|passphrase|auth(?:orization)?\s*[:=]|bearer |session(?:id)?\s*[:=]|token|api[_ -]?key|cookie|command.line|chat message|密钥|密码|验证码").unwrap());
static MASK:LazyLock<Regex>=LazyLock::new(||Regex::new(r#"(?i)https?://\S+|[a-z]:[\\/][^\r\n"]*|[\w.+-]+@[\w.-]+|\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b|\b\d{15,20}\b|[a-z0-9+/=_-]{36,}"#).unwrap());
fn clean(line:&str)->String{
    if OMIT.is_match(line){return "[已隐藏敏感内容]".into()}
    let mut text=MASK.replace_all(line,"[已隐藏]").into_owned();
    if let Ok(name)=std::env::var("USERNAME"){if name.len()>1{text=text.replace(&name,"[用户]")}}
    text.chars().filter(|c|!c.is_control() || *c=='\t').take(650).collect()
}
fn log_tail(root:&Path,rel:&str,name:&str)->Res<Value>{
    let path=root.join(rel);
    library::safe_path(root,&path)?;
    let mut f=fs::File::open(&path)?;
    let bytes=f.metadata()?.len();
    let offset=bytes.saturating_sub(256*1024);
    f.seek(SeekFrom::Start(offset))?;
    let mut buf=vec![];
    f.take(256*1024).read_to_end(&mut buf)?;
    let s=String::from_utf8_lossy(&buf);
    let mut rows=s.lines();
    if offset>0{rows.next();}
    let mut lines=rows.rev().take(1400).map(clean).collect::<Vec<_>>();
    lines.reverse();
    let mut errors=vec![];
    let mut count=0;
    for line in lines.iter().rev(){
        let l=line.to_ascii_lowercase();
        if ["exception","[error","[fatal","error:","fatal error","crash!!!","access violation","could not load","failed to load","out of memory","missing dependency"].iter().any(|key|l.contains(key)){
            count+=1;
            if errors.len()<8 && !errors.contains(line){errors.push(line.clone())}
        }
    }
    Ok(json!({"name":name,"bytes":bytes,"modified":library::modified(&path),"count":count,"errors":errors,"excerpt":lines.join("\n")}))
}
fn collect(game:&Game,shared:&Path)->Vec<Value>{
    let mut logs=vec![];
    for name in ["Player.log","Player-prev.log"]{
        if let Ok(l)=log_tail(shared,name,name){logs.push(l)}
    }
    if let Ok(root)=game.root(){
        for (rel,name) in [("CML/logs/latest.log","CML.log"),("BepInEx/LogOutput.log","BepInEx.log"),("error.log","Unity-error.log")]{
            if let Ok(l)=log_tail(root,rel,name){logs.push(l)}
        }
    }
    logs
}
fn analysis(game:&Game,runs:&[Value],logs:&[Value])->Vec<&'static str>{
    let mut hints=vec![];
    let text=logs.iter().filter(|l|l["name"]!="Player-prev.log").map(|l|l["excerpt"].as_str().unwrap_or("")).collect::<Vec<_>>().join("\n").to_ascii_lowercase();
    let has=|keys:&[&str]|keys.iter().any(|s|text.contains(s));
    if game.loader=="冲突"{hints.push("检测到两套加载器。请在独立版本中只启用一套，再逐项恢复模组。")}
    if has(&["missingmethodexception","typeloadexception","could not load file or assembly","missing dependency","reflectiontypeloadexception"]){
        hints.push("发现程序集或依赖异常。核对游戏版本、加载器和报错插件需要的前置模组版本。")
    }
    if has(&["outofmemoryexception","out of memory","could not allocate memory"]){
        hints.push("日志显示内存分配失败。先关闭占用较大的程序，降低贴图和分辨率后重试。")
    }
    if has(&["dxgi_error_device","failed to initialize graphics","d3d11: failed","graphics device lost"]){
        hints.push("发现图形设备错误。可在画面设置中改为 Direct3D 11 和窗口模式后再试。")
    }
    if has(&["unauthorizedaccessexception","access is denied","sharing violation"]){
        hints.push("游戏读写文件失败。检查存档和游戏目录是否可写，并关闭正在占用文件的程序。")
    }
    if has(&["nullreferenceexception","harmonyexception","argumentoutofrangeexception"]){
        hints.push("发现脚本异常。先备份存档，再从最近加装的模组开始逐组停用，比较复现结果。")
    }
    if runs.first().is_some_and(|r|r["state"]=="abnormal" || r["state"]=="failed") && hints.is_empty(){
        hints.push("暂时无法从日志确定原因。建议先检查启动参数和游戏完整性，在独立目录用同版本原版对照启动。")
    }
    hints
}
fn snapshot(app:&AppHandle,game:&Game)->Res<Value>{
    let mut runs=history(app,&game.id);
    if matches!(games::running_pid(),Ok(None)){
        for r in &mut runs{
            if r["state"]=="running" || (r["state"]=="pending" && now().saturating_sub(r["time"].as_u64().unwrap_or(0))>125){
                r["state"]=json!("unknown");r["text"]=json!("未记录到退出结果")
            }
        }
    }
    let logs=collect(game,&crate::saves::root()?);
    let hints=analysis(game,&runs,&logs);
    Ok(json!({"runs":runs,"logs":logs,"hints":hints}))
}
pub fn report(app:&AppHandle,game:&Game)->Res<Value>{
    let mut data=snapshot(app,game)?;
    for log in data["logs"].as_array_mut().unwrap(){log.as_object_mut().unwrap().remove("excerpt");}
    Ok(data)
}
fn write_zip(game:&Game,data:&Value,logs:bool,mods:bool,dest:&Path)->Res<()>{
    if dest.try_exists()?{return Err("文件已存在，请更换报告名称。".into())}
    let temp=tempfile::NamedTempFile::new_in(dest.parent().ok_or("保存路径无效。")?)?;
    let mut zip=zip::ZipWriter::new(temp.reopen()?);
    let opt=zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut summary=format!("未知伤亡启动器 {} 测试版\r\n版本　{}\r\n构建　{}\r\n加载器　{}\r\n系统　Windows {}\r\n\r\n最近启动记录（Unix 时间，秒）\r\n",env!("CARGO_PKG_VERSION"),clean(&game.name),game.build,game.loader,std::env::consts::ARCH);
    for run in data["runs"].as_array().unwrap(){
        summary+=&format!("{}  {}  {}  {} 秒\r\n",run["time"],run["mode"].as_str().unwrap_or(""),clean(run["text"].as_str().unwrap_or("")),run["seconds"].as_u64().unwrap_or(0));
    }
    summary+="\r\n排查建议（日志线索仅供参考）\r\n";
    for hint in data["hints"].as_array().unwrap(){summary+=hint.as_str().unwrap_or("");summary+="\r\n"}
    summary+="\r\n共享的 Unity 日志可能来自其他版本。报告未收集存档、配置、进程转储和启动参数。\r\n";
    zip.start_file("诊断摘要.txt",opt)?;
    zip.write_all(summary.as_bytes())?;
    if mods{
        zip.start_file("模组清单.txt",opt)?;
        for m in &game.mods{writeln!(zip,"{}　{}",if m.enabled{"已启用"}else{"已停用"},clean(&m.name))?;}
    }
    if logs{
        for log in data["logs"].as_array().unwrap(){
            zip.start_file(format!("logs/{}",log["name"].as_str().unwrap()),opt)?;
            zip.write_all(log["excerpt"].as_str().unwrap().as_bytes())?;
        }
    }
    zip.finish()?;
    temp.persist_noclobber(dest)?;
    Ok(())
}
pub fn export(app:&AppHandle,game:&Game,logs:bool,mods:bool)->Res<Option<String>>{
    let Some(dest)=rfd::FileDialog::new().set_title("导出本地诊断报告").set_file_name(format!("CU-Report-{}-{}.zip",game.id,now())).add_filter("诊断压缩包",&["zip"]).save_file() else{return Ok(None)};
    let dest=dest.with_extension("zip");
    write_zip(game,&snapshot(app,game)?,logs,mods,&dest)?;
    Ok(Some(dest.display().to_string()))
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn private_report()->Res<()>{
        let dir=tempfile::tempdir()?;
        let g=Game{id:"test".into(),path:Some(dir.path().to_owned()),name:"测试".into(),build:"1".into(),mods:vec![],loader:"BepInEx".into(),progress:None};
        let mut big=fs::File::create(dir.path().join("Player.log"))?;
        big.set_len(20<<20)?;
        big.seek(SeekFrom::End(0))?;
        writeln!(big,"\nAPIKey=DO_NOT_EXPORT\n[Error] MissingMethodException\n192.168.1.2 user@example.org C:\\Users\\test\\private")?;
        drop(big);
        let logs=collect(&g,dir.path());
        assert_eq!(logs.len(),1);
        assert_eq!(logs[0]["count"],1);
        assert!(!logs[0].to_string().contains("DO_NOT_EXPORT"));
        for s in ["192.168.1.2","user@example.org","private"]{assert!(!logs[0].to_string().contains(s))}
        let hints=analysis(&g,&[],&logs);
        assert_eq!(hints.len(),1);
        let data=json!({"logs":logs,"hints":hints,"runs":[]});
        for include in [true,false]{
            let p=dir.path().join(format!("{include}.zip"));
            write_zip(&g,&data,include,include,&p)?;
            let archive=zip::ZipArchive::new(fs::File::open(&p)?)?;
            assert_eq!(archive.len(),if include{3}else{1});
            assert!(write_zip(&g,&data,true,true,&p).is_err());
        }
        assert_eq!(result(Some(0)).0,"ok");
        assert_eq!(result(Some(0xc0000005)).0,"abnormal");
        assert_eq!(result(None).0,"unknown");
        Ok(())
    }
    #[test]
    #[ignore="只读取本机游戏日志末尾，不输出日志内容"]
    fn read_local()->Res<()>{
        for g in games::inventory(&[]){
            let entries=collect(&g,&crate::saves::root()?);
            println!("{} 日志 {} 份，线索 {} 类",g.name,entries.len(),analysis(&g,&[],&entries).len());
            assert!(entries.iter().all(|l|l["excerpt"].as_str().unwrap().len()<=1024*1024));
        }
        Ok(())
    }
}
