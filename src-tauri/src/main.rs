#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod games;
mod packs;
mod transfer;
mod nexus;
mod library;
mod saves;
mod vault;
mod distribution;
mod bundles;
mod skins;
mod upstream;
mod diagnostics;
mod github;
mod releases;
mod portable;
mod tray;
mod translation;
mod mod_batch;

use games::Game;
use packs::Package;
use std::{error::Error,fs,io::Write,path::PathBuf,sync::Mutex};
use tauri::{AppHandle, Manager};

type Res<T> = Result<T,Box<dyn Error+Send+Sync>>;
type Reply<T> = Result<T,String>;

#[derive(Default)]
struct State {
    catalog: Mutex<Vec<Package>>,
    pending: Mutex<Option<portable::Pending>>,
    write_lock: Mutex<()>,
}

fn safe_name(name:&str)->bool {
    let stem=name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    !name.is_empty() && !name.ends_with([' ','.']) && !name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        && !name.chars().any(char::is_control) && !matches!(stem.as_str(),"CON"|"NUL"|"AUX"|"PRN"|"CONIN$"|"CONOUT$")
        && !(stem.len()==4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit())
}

fn config(app:&AppHandle)->Res<PathBuf>{
    Ok(app.path().app_local_data_dir()?.join("versions.json"))
}
fn local_dirs(app:&AppHandle)->Res<Vec<PathBuf>> {
    let path=config(app)?;
    if !path.try_exists()? {return Ok(vec![])}
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}
fn find(app:&AppHandle,id:&str)->Res<Game> {
    games::inventory(&local_dirs(app)?).into_iter().find(|g|g.id==id).ok_or_else(||"找不到此游戏版本，请刷新。".into())
}

async fn run<T:Send+'static>(f:impl FnOnce()->Res<T>+Send+'static)->Reply<T>{
    tauri::async_runtime::spawn_blocking(f).await.map_err(|_|"后台任务中断，请重试。".to_owned())?
        .map_err(|err|err.to_string())
}
async fn with_lock<T:Send+'static>(app:AppHandle,f:impl FnOnce(&AppHandle)->Res<T>+Send+'static)->Reply<T>{
    run(move||{
        let state=app.state::<State>();
        let _guard=state.write_lock.try_lock().map_err(|_|"请等待当前任务完成。")?;
        f(&app)
    }).await
}

#[tauri::command]
async fn inventory(app:AppHandle)->Reply<Vec<serde_json::Value>> {
    run(move||games::inventory(&local_dirs(&app)?).into_iter().map(|g|{
        let mut data=serde_json::to_value(&g)?;
        if g.path.is_some(){data["manifest"]=serde_json::json!(games::steam_manifest(&g.id))}
        Ok(data)
    }).collect()).await
}
#[tauri::command]
async fn game_action(app:AppHandle,id:String,action:String,options:Option<games::Options>)->Reply<()>{
    with_lock(app,move|app|{
        let game=find(app,&id)?;
        let opts=options.unwrap_or_default();
        if action=="play"{return diagnostics::launch(app,&game,opts)}
        games::act(&game,&action)
    }).await
}
#[tauri::command]
async fn game_diagnostics(app:AppHandle,id:String)->Reply<serde_json::Value>{
    run(move||diagnostics::report(&app,&find(&app,&id)?)).await
}
#[tauri::command]
async fn github_release(app:AppHandle,op:String,tag:Option<String>)->Reply<serde_json::Value>{
    run(move||github::action(&app,&op,tag)).await
}
#[tauri::command]
async fn export_diagnostics(app:AppHandle,id:String,logs:bool,mods:bool)->Reply<Option<String>>{
    run(move||diagnostics::export(&app,&find(&app,&id)?,logs,mods)).await
}
#[tauri::command]
async fn nexus_catalog(query:String,sort:String,page:u32)->Reply<serde_json::Value>{
    run(move||nexus::browse(&query,&sort,page)).await
}
#[tauri::command]
async fn nexus_detail(mod_id:u32)->Reply<serde_json::Value>{
    run(move||nexus::detail(mod_id)).await
}
#[tauri::command]
async fn nexus_endorse(app:AppHandle,mod_id:u32)->Reply<()>{
    run(move||nexus::endorse(mod_id,&vault::load(&app)?)).await
}
#[tauri::command]
async fn nexus_community(mod_id:u32,tab:String,open_tab:bool)->Reply<String>{
    run(move||nexus::community(mod_id,&tab,open_tab)).await
}
#[tauri::command]
async fn nexus_page(mod_id:u32,files:bool)->Reply<()>{
    run(move||nexus::open_page(mod_id,files)).await
}
#[tauri::command]
async fn nexus_files(app:AppHandle,mod_id:u32)->Reply<Vec<serde_json::Value>>{
    run(move||nexus::files(mod_id,&vault::load(&app)?)).await
}
#[tauri::command]
async fn nexus_install(app:AppHandle,id:String,mod_id:u32,file:u32)->Reply<()>{
    with_lock(app,move|app|nexus::install(app,&find(app,&id)?,mod_id,file,&vault::load(app)?)).await
}
#[tauri::command]
async fn nexus_credentials(app:AppHandle,key:Option<String>)->Reply<bool>{
    run(move||vault::update(&app,key)).await
}
#[tauri::command]
async fn nexus_account()->Reply<()>{
    run(||{open::that("https://next.nexusmods.com/settings/api-keys")?;Ok(())}).await
}
#[tauri::command]
async fn add_game(app:AppHandle,mode:String,name:String,url:Option<String>)->Reply<Option<String>> {
    with_lock(app,move|app|{
        let mut dirs=local_dirs(app)?;
        let folder=match mode.as_str() {
            "folder"=>rfd::FileDialog::new().set_title("选择包含 CasualtiesUnknown.exe 的目录").pick_folder(),
            "zip"=>transfer::install_game(app,None,&name)?,
            "depot"=>games::import_depot(&name,&url.ok_or("缺少历史构建编号。")?)?,
            "url"=>transfer::install_game(app,Some(url.ok_or("缺少下载地址。")?),&name)?,
            _=>return Err("不支持的导入方式。".into())
        };
        let Some(root)=folder else {return Ok(None)};
        if !games::is_game(&root){return Err("目录里需要包含 CasualtiesUnknown.exe、UnityPlayer.dll 和游戏数据。".into())}
        register(app,&mut dirs,root)
    }).await
}
fn register(app:&AppHandle,dirs:&mut Vec<PathBuf>,root:PathBuf)->Res<Option<String>>{
        for g in games::inventory(dirs) {
            if g.path.as_ref().is_some_and(|p|p.canonicalize().ok()==root.canonicalize().ok()) {return Ok(Some(g.id))}
        }
        let id=format!("local-{}",dirs.len());
        dirs.push(root);
        let path=config(app)?;
        let parent=path.parent().ok_or("找不到配置目录。")?;
        fs::create_dir_all(parent)?;
        let mut tmp=tempfile::NamedTempFile::new_in(parent)?;
        tmp.write_all(&serde_json::to_vec_pretty(&dirs)?)?;
        tmp.persist(path)?;
        Ok(Some(id))
}
#[tauri::command]
async fn server_feed(server:String)->Reply<serde_json::Value>{
    run(move||distribution::feed(&server)).await
}
#[tauri::command]
async fn server_install(app:AppHandle,id:String,asset:distribution::Asset,server:String)->Reply<Option<String>>{
    with_lock(app,move|app|distribution::install(app,&id,&asset,&server)).await
}
#[tauri::command]
async fn bundle_action(app:AppHandle,id:String,action:String,configs:bool)->Reply<bool>{
    with_lock(app,move|app|bundles::action(&find(app,&id)?,&action,configs)).await
}
#[tauri::command]
async fn pack_export(app:AppHandle,id:String,options:portable::Options)->Reply<bool>{
    with_lock(app,move|app|portable::export(app,&find(app,&id)?,options)).await
}
#[tauri::command]
async fn pack_open(app:AppHandle)->Reply<Option<serde_json::Value>>{
    with_lock(app,portable::open).await
}
#[tauri::command]
async fn pack_import(app:AppHandle,id:String,token:String,configs:bool)->Reply<Option<String>>{
    with_lock(app,move|app|portable::import(app,&id,&token,configs)).await
}
#[tauri::command]
async fn steam_news_page()->Reply<()>{
    run(||{open::that("https://store.steampowered.com/news/app/4576490")?;Ok(())}).await
}
#[tauri::command]
async fn game_news()->Reply<serde_json::Value>{ run(releases::news).await }
#[tauri::command]
async fn batch_download(app:AppHandle,requests:Vec<releases::Request>,server:String)->Reply<Vec<serde_json::Value>>{
    with_lock(app,move|app|releases::batch(app,requests,&server)).await
}
#[tauri::command]
async fn clone_game(app:AppHandle,id:String,name:String)->Reply<Option<String>>{
    with_lock(app,move|app|releases::duplicate(app,&id,&name)).await
}
#[tauri::command]
async fn steam_console()->Reply<()>{
    run(||{open::that("steam://open/console")?;Ok(())}).await
}
#[tauri::command]
async fn catalog(app:AppHandle)->Reply<Vec<Package>> {
    run(move||{
        let list=packs::fetch()?;
        *app.state::<State>().catalog.lock().map_err(|_|"读取目录失败。")?=list.clone();
        Ok(list)
    }).await
}
fn resolve(app:&AppHandle,id:&str,package:&str)->Res<(Game,Vec<Package>)>{
    let game=find(app,id)?;
    let state=app.state::<State>();
    let catalog=state.catalog.lock().map_err(|_|"请重新加载模组列表。")?;
    let plan=packs::plan(&game,&catalog,package)?;
    Ok((game,plan))
}
#[tauri::command]
async fn preview(app:AppHandle,id:String,package:String)->Reply<Vec<Package>>{
    run(move||Ok(resolve(&app,&id,&package)?.1)).await
}
#[tauri::command]
async fn install(app:AppHandle,id:String,package:String,approved:Vec<String>)->Reply<()> {
    with_lock(app,move|app|{
        let (game,plan)=resolve(app,&id,&package)?;
        if plan.iter().map(|p|format!("{}-{}",p.id,p.version)).ne(approved) {
            return Err("安装清单已变化，请重新确认。".into())
        }
        packs::install(Some(app),&game,&plan)
    }).await
}
#[tauri::command]
async fn toggle_mod(app:AppHandle,id:String,name:String,enabled:bool)->Reply<()>{
    with_lock(app,move|app|packs::toggle(&find(app,&id)?,&name,enabled)).await
}
#[tauri::command]
async fn import_mod(app:AppHandle,id:String)->Reply<bool>{
    with_lock(app,move|app|packs::import(&find(app,&id)?)).await
}
#[tauri::command]
async fn mod_info(app:AppHandle,id:String,name:String,enabled:bool)->Reply<serde_json::Value>{
    run(move||library::info(&find(&app,&id)?,&name,enabled)).await
}
#[tauri::command]
async fn mod_config(app:AppHandle,id:String,name:String,enabled:bool,path:String,original:Option<String>,content:Option<String>,restore:bool)->Reply<serde_json::Value>{
    with_lock(app,move|app|library::config(&find(app,&id)?,&name,enabled,&path,original,content,restore)).await
}
#[tauri::command]
async fn save_list()->Reply<serde_json::Value>{
    run(||saves::list(&saves::root()?)).await
}
#[tauri::command]
async fn save_action(app:AppHandle,id:String,action:String)->Reply<bool>{
    with_lock(app,move|_|{games::check_stopped()?;saves::manage(&saves::root()?,&id,&action)}).await
}
#[tauri::command]
async fn skin_info(app:AppHandle,id:String,mode:String,species:String)->Reply<serde_json::Value>{
    run(move||skins::scan(&find(&app,&id)?,&mode,&species)).await
}
#[tauri::command]
async fn skin_action(app:AppHandle,id:String,change:skins::Change)->Reply<bool>{
    with_lock(app,move|app|skins::change(&find(app,&id)?,change)).await
}
#[tauri::command]
async fn upstream_file(app:AppHandle,id:String,mod_id:u32,file:u32,save_only:bool)->Reply<String>{
    with_lock(app,move|app|upstream::fetch(app,&find(app,&id)?,mod_id,file,save_only)).await
}
#[tauri::command]
async fn official_demo()->Reply<()>{
    run(||{open::that("https://orsonik.itch.io/scav-prototype")?;Ok(())}).await
}

fn main() {
    tauri::Builder::default().manage(State::default())
        .manage(tray::TrayState::default())
        .setup(|app| {
            // 托盘创建失败也允许启动，关闭按钮仍可正常退出。
            let _ = tray::install(app.handle());
            Ok(())
        })
        .on_window_event(tray::window_event)
        .invoke_handler(tauri::generate_handler![tray::tray_options,translation::translate_public,translation::microsoft_translate,mod_batch::install_mod_batch,mod_batch::known_dependencies,pack_export,pack_open,pack_import,batch_download,steam_news_page,game_news,clone_game,inventory,game_action,github_release,game_diagnostics,export_diagnostics,add_game,catalog,preview,install,toggle_mod,import_mod,mod_info,mod_config,save_list,save_action,official_demo,nexus_catalog,nexus_detail,nexus_endorse,nexus_community,nexus_page,nexus_files,nexus_install,nexus_account,nexus_credentials,server_feed,server_install,bundle_action,steam_console,skin_info,skin_action,upstream_file])
        .run(tauri::generate_context!()).expect("启动器初始化失败");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_invalid_components(){
        for name in ["", "..","C:","foo/bar",r"..\x","mod.zip:exe","AUX.txt","con","LPT2","a."]{
            assert!(!safe_name(name),"{name}");
        }
        assert!(safe_name("未知伤亡 v5.1"));
    }
}
