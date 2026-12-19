use crate::{library::{regular,safe_path,json_file,modified},safe_name,Res};
use serde_json::{json,Value};
use std::{fs,io::Read,path::{Path,PathBuf},time::{SystemTime,UNIX_EPOCH}};

pub fn root()->Res<PathBuf>{
    Ok(PathBuf::from(std::env::var_os("USERPROFILE").ok_or("找不到用户目录。")?).join("AppData/LocalLow/Orsoniks/CasualtiesUnknown"))
}
fn entries(dir:&Path)->Vec<PathBuf>{
    if !regular(dir){return vec![]}
    let mut paths:Vec<_>=fs::read_dir(dir).into_iter().flatten().flatten().map(|e|e.path()).filter(|p|regular(p)).collect();
    paths.sort();
    paths
}
fn name(p:&Path)->String{p.file_name().unwrap_or_default().to_string_lossy().to_string()}
fn single(s:&str)->bool{safe_name(s) && s.to_ascii_lowercase().ends_with(".sv")}
fn slot(s:&str)->bool{s.strip_prefix("slot").is_some_and(|v|!v.is_empty() && v.bytes().all(|b|b.is_ascii_digit()))}
fn source(root:&Path,key:&str)->Res<PathBuf>{
    let p=if single(key){root.join(key)}else if slot(key){root.join("mp_save/slots").join(key)}else{return Err("未知的存档槽位。".into())};
    safe_path(root,&p)?;
    Ok(p)
}
fn stats(p:&Path)->Res<Value>{
    if !regular(p){return Err("未找到存档数据。".into())}
    let file=fs::File::open(p)?;
    let mut data=Vec::new();
    flate2::read::GzDecoder::new(file.take(16<<20)).take((32<<20)+1).read_to_end(&mut data)?;
    if data.len()>32<<20{return Err("存档过大。".into())}
    let v:Value=serde_json::from_slice(data.strip_prefix(&[239,187,191]).unwrap_or(&data))?;
    let b=&v["body"];
    Ok(json!({"time":v["runTime"],"distance":v["totalTraveled"],"calories":v["caloriesConsumed"],"layer":v["biome"],
        "age":v["cAge"],"height":v["cHeight"],"character":v["cId"],"items":v["items"].as_array().map(Vec::len),
        "oxygen":b["bloodOxygen"],"blood":b["bloodVolume"],"pulse":b["heartRate"],"temperature":b["temperature"],
        "energy":b["energy"],"stamina":b["stamina"],"loops":v["endlessLoops"],"cargo":v["hasCargo"]}))
}
fn describe(path:&Path,active:&str)->Value{
    let key=name(path);
    let multi=slot(&key);
    let mut players=vec![];
    let mut meta=Value::Null;
    let mut generations=0;
    let mut main=path.to_owned();
    if multi {
        let current=path.join("current.json");
        if regular(&current){
            if let Ok(data)=json_file(&current){
                meta=data["meta"].clone();
                if let Some(gen)=data["generation"].as_str().filter(|v|safe_name(v)){
                    let dir=path.join(gen);
                    if regular(&dir){
                        main=dir.join("save.sv");
                        for part in entries(&dir).into_iter().filter(|p|p.is_dir()).take(64) {
                            if let Ok(state)=stats(&part.join("save.sv")){
                                players.push(json!({"name":name(&part).trim_start_matches("NAME_"),"stats":state}))
                            }
                        }
                    }
                }
            }
        }
        generations=entries(path).iter().filter(|p|p.is_dir() && regular(&p.join("save.sv"))).count();
    }
    let state=stats(&main).ok();
    json!({"key":key,"active":multi && key==active,"meta":meta,"stats":state,"players":players,"generations":generations,
        "modified": if multi {modified(&path.join("current.json"))}else{modified(path)}})
}
const HISTORY:&str=".cu-snapshots";
pub fn list(root:&Path)->Res<Value>{
    let mut saves=vec![];
    let mut backups=vec![];
    let mut reports=vec![];
    if !root.exists(){return Ok(json!({"saves":[],"backups":[],"reports":[]}))}
    if !regular(root){return Err("无法读取存档根目录。".into())}
    let mp=root.join("mp_save/slots");
    safe_path(root,&mp)?;
    let active_file=root.join("mp_save/active_slot.json");
    let active=if regular(&active_file){format!("slot{}",json_file(&active_file).unwrap_or_default())}else{String::new()};
    for p in entries(root).into_iter().filter(|p|p.is_file() && single(&name(p))).chain(entries(&mp).into_iter().filter(|p|p.is_dir() && slot(&name(p)))) {
        saves.push(describe(&p,&active));
    }
    saves.sort_by_key(|s|std::cmp::Reverse(s["modified"].as_u64()));
    for dir in entries(&root.join(HISTORY)).into_iter().rev(){
        let id=name(&dir);
        if !valid_snapshot(&id){continue}
        if let Some(p)=entries(&dir).into_iter().find(|p|single(&name(p)) || slot(&name(p))){
            backups.push(json!({"id":id,"key":name(&p),"time":modified(&dir),"archived":id.ends_with("-archived")}));
        }
    }
    for p in entries(&root.join("casualty_reports")).into_iter().rev().filter(|p|name(p).ends_with(".json")).take(250){
        if let Ok(data)=json_file(&p){
            if let Some(lines)=data["Lines"].as_array(){
                reports.push(json!({"time":data["SavedAtUtc"],"lines":lines.iter().filter_map(Value::as_str).take(200).collect::<Vec<_>>() }));
            }
        }
    }
    Ok(json!({"saves":saves,"backups":backups,"reports":reports}))
}
fn valid_snapshot(id:&str)->bool{
    id.split_once('-').is_some_and(|(a,b)|!a.is_empty() && a.bytes().all(|c|c.is_ascii_digit()) && matches!(b,"backup"|"archived"|"before"))
}
pub(crate) fn copy_tree(from:&Path,to:&Path,depth:u32,budget:&mut u64)->Res<()>{
    if depth==0 || !regular(from) || to.try_exists()? {return Err("存档包含异常路径，未覆盖文件。".into())}
    if from.is_dir(){
        fs::create_dir(to)?;
        for e in fs::read_dir(from)?{
            let e=e?;
            if !safe_name(&name(&e.path())){return Err("存档包含异常文件名。".into())}
            copy_tree(&e.path(),&to.join(e.file_name()),depth-1,budget)?;
        }
    }else{
        *budget=budget.checked_sub(from.metadata()?.len()).ok_or("复制内容超过允许的大小。")?;
        fs::copy(from,to)?;
    }
    Ok(())
}
fn stamp()->u128{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()}
pub fn manage(root:&Path,id:&str,action:&str)->Res<bool>{
    if !regular(root){return Err("找不到游戏存档目录。".into())}
    let history=root.join(HISTORY);
    safe_path(root,&history)?;
    fs::create_dir_all(&history)?;
    if action=="open"{open::that(history)?;return Ok(true)}
    if action=="restore" {
        if !valid_snapshot(id){return Err("备份编号无效。".into())}
        let dir=history.join(id);
        safe_path(root,&dir)?;
        let data=entries(&dir);
        if data.len()!=1 {return Err("备份不完整。".into())}
        let key=name(&data[0]);
        let dest=source(root,&key)?;
        if slot(&key)!=data[0].is_dir(){return Err("备份类型无效。".into())}
        let staged=tempfile::tempdir_in(&history)?;
        let next=staged.path().join(&key);
        copy_tree(&data[0],&next,16,&mut (2u64<<30))?;
        fs::create_dir_all(dest.parent().unwrap())?;
        let prior=history.join(format!("{}-before",stamp()));
        if dest.try_exists()?{
            fs::create_dir(&prior)?;
            fs::rename(&dest,prior.join(&key))?;
        }
        if let Err(e)=fs::rename(next,&dest){
            if prior.is_dir(){fs::rename(prior.join(&key),dest)?;}
            return Err(e.into())
        }
        return Ok(true)
    }
    let path=source(root,id)?;
    if !regular(&path) || slot(id)!=path.is_dir(){return Err("存档已发生变化，请重新扫描。".into())}
    match action {
        "archive"=>{
            let dir=history.join(format!("{}-archived",stamp()));
            fs::create_dir(&dir)?;
            fs::rename(path,dir.join(id))?;
        }
        "backup"|"export"=>{
            let folder=if action=="export"{
                let Some(dir)=rfd::FileDialog::new().set_title("选择导出存档的位置").pick_folder() else{return Ok(false)};
                if dir.canonicalize()?.starts_with(root.canonicalize()?){return Err("请选择游戏存档目录以外的位置。".into())}
                dir
            }else{history};
            let staged=tempfile::tempdir_in(&folder)?;
            copy_tree(&path,&staged.path().join(id),16,&mut (2u64<<30))?;
            fs::rename(staged.path(),folder.join(format!("{}-backup",stamp())))?;
        }
        _=>return Err("未知存档操作。".into())
    }
    Ok(true)
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn snapshot_roundtrip(){
        let tmp=tempfile::tempdir().unwrap();
        let root=tmp.path();
        let p=root.join("mp_save/slots/slot1");
        fs::create_dir_all(p.join("g/NAME_one")).unwrap();
        fs::write(p.join("current.json"),r#"{"generation":"g","meta":{"layer":2}}"#).unwrap();
        let file=p.join("g/NAME_one/save.sv");
        fs::write(&file,"old").unwrap();
        manage(root,"slot1","backup").unwrap();
        let list1=list(root).unwrap();
        let id=list1["backups"][0]["id"].as_str().unwrap();
        fs::write(&file,"new").unwrap();
        manage(root,id,"restore").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(),"old");
        assert_eq!(list(root).unwrap()["backups"].as_array().unwrap().len(),2);
        manage(root,"slot1","archive").unwrap();
        assert!(!p.exists());
        manage(root,id,"restore").unwrap();
        assert!(file.is_file());
        assert!(manage(root,"../slot1","archive").is_err());
        assert!(manage(root,"../evil.sv","backup").is_err());
    }
    #[test]
    #[ignore="只读检查本机存档及配置"]
    fn local_read_only(){
        let data=list(&root().unwrap()).unwrap();
        for s in data["saves"].as_array().unwrap(){println!("{} layer={} time={} players={}",s["key"],s["meta"]["layer"],s["stats"]["time"],s["players"].as_array().unwrap().len());}
        println!("reports={}",data["reports"].as_array().unwrap().len());
        for g in crate::games::inventory(&[]){
            println!("{} installed={} progress={:?}",g.name,g.path.is_some(),g.progress);
            for m in &g.mods{
                let v=crate::library::info(&g,&m.name,m.enabled).unwrap();
                if let Some(c)=v["configs"].as_array().unwrap().iter().find(|c|c["matched"]==true){
                    crate::library::config(&g,&m.name,m.enabled,c["path"].as_str().unwrap(),None,None,false).unwrap();
                    println!("{} -> {}",m.name,c["path"]);
                }
            }
        }
    }
}
