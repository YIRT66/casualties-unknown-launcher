use crate::{games::{self, Game}, safe_name, Res};
use serde_json::{json,Value};
use std::{fs, io::{Read,Write},path::{Path,PathBuf},time::UNIX_EPOCH};
#[cfg(windows)]
use std::os::windows::fs::MetadataExt;

pub fn regular(path:&Path)->bool {
    let Ok(meta)=path.symlink_metadata() else {return false};
    #[cfg(windows)]
    if meta.file_attributes() & 0x400 != 0 {return false}
    meta.is_file() || meta.is_dir()
}

pub fn safe_path(root:&Path, path:&Path)->Res<()> {
    let mut cursor=root.to_path_buf();
    for part in path.strip_prefix(root)?.components() {
        if !matches!(part,std::path::Component::Normal(_)) || !safe_name(&part.as_os_str().to_string_lossy()){
            return Err("无效的文件路径。".into())
        }
        cursor.push(part);
        match cursor.symlink_metadata(){
            Ok(_) if !regular(&cursor)=>return Err("为保护本地文件，无法操作链接或重解析点。".into()),
            Err(e) if e.kind()!=std::io::ErrorKind::NotFound=>return Err(e.into()),
            _=>{}
        }
    }
    Ok(())
}
pub fn read(path:&Path,limit:u64)->Res<String>{
    let mut data=String::new();
    fs::File::open(path)?.take(limit+1).read_to_string(&mut data)
        .map_err(|_|"当前只能编辑 UTF-8 文本文件。")?;
    if data.len() as u64>limit {return Err("文件太大，无法在启动器内编辑。".into())}
    Ok(data)
}
pub fn json_file(path:&Path)->Res<Value>{
    Ok(serde_json::from_str(read(path,1024*1024)?.trim_start_matches('\u{feff}'))?)
}
pub fn modified(path:&Path)->u64{
    path.metadata().and_then(|m|m.modified()).ok().and_then(|t|t.duration_since(UNIX_EPOCH).ok()).map_or(0,|t|t.as_secs())
}

fn walk(dir:&Path,depth:u8,out:&mut Vec<PathBuf>){
    if depth==0 || !regular(dir){return}
    let Ok(entries)=fs::read_dir(dir) else {return};
    for e in entries.flatten().take(1500) {
        if out.len()>=2000 {break}
        let p=e.path();
        if !regular(&p){continue}
        if p.is_dir(){walk(&p,depth-1,out)} else {out.push(p)}
    }
}
fn file_name(p:&Path)->String {p.file_name().unwrap_or_default().to_string_lossy().to_lowercase()}
fn editable(p:&Path)->bool{
    let n=file_name(p);
    !matches!(n.as_str(),"mod.json"|"manifest.json"|"package.json") &&
        !n.ends_with(".deps.json") && !n.ends_with(".runtimeconfig.json") &&
        [".ini",".cfg",".json",".toml",".yaml",".yml",".conf"].iter().any(|s|n.ends_with(s))
}

fn files(game:&Game,name:&str,enabled:bool)->Res<(PathBuf,Vec<PathBuf>,Vec<PathBuf>)>{
    let root=game.root()?;
    let item=game.mods.iter().find(|m|m.name==name && m.enabled==enabled).ok_or("模组列表已变化，请刷新。")?;
    let base=if enabled || item.marker{game.plugins()?} else {game.disabled()?}.join(name);
    safe_path(root,&base)?;
    let mut own=vec![];
    if base.is_dir(){walk(&base,6,&mut own)}else{own.push(base.clone())}
    let mut cfg=own.iter().filter(|p|editable(p)).cloned().collect::<Vec<_>>();
    for folder in ["CML/bepinex/config","CML/mod-settings","BepInEx/config"] {
        let dir=root.join(folder);
        if safe_path(root,&dir).is_err(){continue}
        let mut other=vec![];
        walk(&dir,5,&mut other);
        cfg.extend(other.into_iter().filter(|p|editable(p)));
    }
    cfg.sort();
    Ok((base,own,cfg))
}
fn norm(s:&str)->String {s.to_lowercase().chars().filter(|c|c.is_alphanumeric()).collect()}
pub fn info(game:&Game,name:&str,enabled:bool)->Res<Value>{
    let root=game.root()?;
    let (base,own,cfg)=files(game,name,enabled)?;
    let mut manifest=Value::Null;
    let mut notes=String::new();
    let mut contents=Vec::new();
    let mut tokens=vec![];
    for p in &own {
        let n=file_name(p);
        if matches!(n.as_str(),"manifest.json"|"mod.json"){manifest=json_file(p).unwrap_or_default()}
        if matches!(n.as_str(),"readme.md"|"readme.txt"){notes=read(p,256*1024).unwrap_or_default()}
        if n.ends_with(".dll"){tokens.push(norm(n.trim_end_matches(".dll")))}
        contents.push(p.strip_prefix(root)?.to_string_lossy().into_owned());
    }
    if file_name(&base).ends_with(".zip"){
        if let Ok(mut zip)=zip::ZipArchive::new(fs::File::open(&base)?) {
            contents.clear();
            for i in 0..zip.len().min(1500){
                let Ok(file)=zip.by_index(i) else {continue};
                if file.is_dir(){continue}
                contents.push(file.name().to_owned());
                let n=file.name().rsplit(['/', '\\']).next().unwrap_or("").to_lowercase();
                if n.ends_with(".dll"){tokens.push(norm(n.trim_end_matches(".dll")))}
                if file.size()>256*1024 || !matches!(n.as_str(),"manifest.json"|"mod.json"|"readme.md"|"readme.txt"){continue}
                let mut s=String::new();
                if file.take(256*1024).read_to_string(&mut s).is_err(){continue}
                if n.ends_with(".json"){manifest=serde_json::from_str(s.trim_start_matches('\u{feff}')).unwrap_or_default()}else{notes=s}
            }
        }
    }
    for key in ["name","id","assembly"] {
        if let Some(s)=manifest[key].as_str(){tokens.push(norm(s.trim_end_matches(".dll")))}
    }
    tokens.push(norm(name.split([' ','-','.']).next().unwrap_or("")));
    let mut configs=cfg.iter().map(|p|{
        let rel=p.strip_prefix(root).unwrap().to_string_lossy();
        let key=norm(&rel);
        let primary=norm(name.split([' ','.','-']).next().unwrap_or(""));
        let score=if p.starts_with(&base){4}
            else if primary=="casualtiestogether" && key.contains("casualtiesmp"){3}
            else if primary.len()>=4 && key.contains(&primary){2}
            else if tokens.iter().any(|s|s.len()>=4 && key.contains(s)){1}else{0};
        json!({"path":rel,"matched":score>0,"priority":score})
    }).collect::<Vec<_>>();
    configs.sort_by_key(|c|std::cmp::Reverse(c["priority"].as_u64()));
    let size=own.iter().filter_map(|p|p.metadata().ok()).map(|m|m.len()).sum::<u64>();
    Ok(json!({"path":base,"size":size,"modified":modified(&base),"manifest":manifest,"readme":notes,"files":contents,"configs":configs}))
}

pub(crate) fn write_atomic(path:&Path,data:&str)->Res<()>{
    let mut tmp=tempfile::NamedTempFile::new_in(path.parent().ok_or("缺少父目录。")?)?;
    tmp.write_all(data.as_bytes())?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}

pub fn config(game:&Game,name:&str,enabled:bool,path:&str,original:Option<String>,content:Option<String>,restore:bool)->Res<Value>{
    let root=game.root()?;
    let (_,_,cfg)=files(game,name,enabled)?;
    let file=cfg.iter().find(|p|p.strip_prefix(root).is_ok_and(|rel|rel.to_string_lossy()==path)).ok_or("配置不存在或不属于此版本。")?;
    safe_path(root,file)?;
    let backup=file.with_file_name(format!("{}.cu-bak",file.file_name().unwrap().to_string_lossy()));
    safe_path(root,&backup)?;
    let limit=2*1024*1024;
    let mut text=read(file,limit)?;
    if restore || content.is_some(){
        games::check_stopped()?;
        if original.as_ref()!=Some(&text){return Err("文件已被其他程序修改，请重新读取后再保存。".into())}
        let next=if restore{read(&backup,limit)?}else{content.unwrap()};
        if next.len() as u64>limit || next.contains('\0'){return Err("配置内容过大或包含空字符。".into())}
        if file_name(file).ends_with(".json"){
            serde_json::from_str::<Value>(next.trim_start_matches('\u{feff}')).map_err(|e|format!("JSON 格式错误，{e}"))?;
        }
        if text!=next{
            write_atomic(&backup,&text)?;
            write_atomic(file,&next)?;
            text=next;
        }
    }
    Ok(json!({"content":text,"backup":backup.is_file()}))
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn configuration_roundtrip(){
        let tmp=tempfile::tempdir().unwrap();
        let root=tmp.path();
        fs::create_dir_all(root.join("Mods/Example")).unwrap();
        fs::write(root.join("Mods/Example/settings.json"),"{}").unwrap();
        let mut g=Game{id:"test".into(),name:"test".into(),path:Some(root.to_owned()),loader:"CML".into(),build:String::new(),mods:vec![],progress:None};
        g.mods=crate::packs::list(&g);
        let details=info(&g,"Example",true).unwrap();
        let path=details["configs"][0]["path"].as_str().unwrap();
        let edit=|src:&str,dst:&str,undo|config(&g,"Example",true,path,Some(src.into()),Some(dst.into()),undo);
        assert!(edit("{}","bad",false).is_err());
        edit("{}","[1]",false).unwrap();
        assert!(edit("{}","[]",false).is_err());
        assert_eq!(edit("[1]","",true).unwrap()["content"],"{}");
        assert!(config(&g,"Example",true,"../settings.json",None,None,false).is_err());
    }
}
