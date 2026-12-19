use crate::{packs, Res};
use serde::Serialize;
use std::{fs, path::{Path, PathBuf}, process::Command};
use windows_sys::Win32::{Foundation::{CloseHandle, INVALID_HANDLE_VALUE}, System::{Diagnostics::ToolHelp::*, Registry::*}};

pub const GAME_EXE: &str = "CasualtiesUnknown.exe";
pub const APP_IDS: [&str; 2] = ["4576490", "4576510"];

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    pub id: String,
    pub name: String,
    pub path: Option<PathBuf>,
    pub build: String,
    pub loader: String,
    pub progress: Option<u32>,
    pub mods: Vec<packs::LocalMod>,
}

impl Game {
    pub fn root(&self) -> Res<&Path> {
        self.path.as_deref().ok_or_else(|| "游戏尚未安装，请先下载或添加本地版本。".into())
    }
    pub fn plugins(&self) -> Res<PathBuf> {
        Ok(self.root()?.join(match self.loader.as_str() {
            "CML" => "Mods",
            "BepInEx" => "BepInEx/plugins",
            _ => return Err("未找到可用的加载器，请先安装 BepInEx。".into())
        }))
    }
    pub fn disabled(&self) -> Res<PathBuf> {
        Ok(self.root()?.join(".cu-disabled").join(&self.loader))
    }
}

fn reg_steam() -> Option<PathBuf> {
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
    let mut buf = [0u16; 1024];
    let mut bytes = std::mem::size_of_val(&buf) as u32;
    // 只查询当前用户的 Steam 安装目录。缓冲区以字节为单位传递。
    let result = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, wide(r"Software\Valve\Steam").as_ptr(),
            wide("SteamPath").as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(),
            buf.as_mut_ptr().cast(), &mut bytes)
    };
    if result != 0 || bytes < 2 {return None}
    Some(PathBuf::from(String::from_utf16_lossy(&buf[..bytes as usize / 2 - 1]).replace('/', r"\")))
}

fn field<'a>(text: &'a str, name: &str) -> impl Iterator<Item = &'a str> {
    let key = format!("\"{name}\"");
    text.lines().filter_map(move |line| {
        line.trim().strip_prefix(&key)?.trim().strip_prefix('"')?.strip_suffix('"')
    })
}

pub(crate) fn steam_manifest(id:&str)->Option<String>{
    if !APP_IDS.contains(&id){return None}
    for dir in libraries(){
        let Ok(acf)=fs::read_to_string(dir.join(format!("appmanifest_{id}.acf"))) else{continue};
        if let Some(m)=field(&acf,"manifest").next(){return Some(m.to_owned())};
    }
    None
}

fn libraries() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let default = std::env::var_os("ProgramFiles(x86)").map(|p| PathBuf::from(p).join("Steam"));
    for root in reg_steam().into_iter().chain(default) {
        let apps = root.join("steamapps");
        if !apps.is_dir() {continue}
        dirs.push(apps.clone());
        if let Ok(data) = fs::read_to_string(apps.join("libraryfolders.vdf")) {
            for item in field(&data, "path") {
                let dir = PathBuf::from(item.replace(r"\\", r"\")).join("steamapps");
                if !dirs.contains(&dir) {dirs.push(dir)}
            }
        }
    }
    dirs
}

pub fn is_game(path: &Path) -> bool {
    path.join(GAME_EXE).is_file() && path.join("CasualtiesUnknown_Data").is_dir()
        && path.join("UnityPlayer.dll").is_file()
}

pub(crate) fn inspect(game: &mut Game) {
    let Some(root) = game.path.as_ref() else {return};
    let data = root.join("CasualtiesUnknown_Data");
    let cml = data.join("Managed/CasualtiesLoader.dll").is_file()
        && ["ScriptingAssemblies.json", "RuntimeInitializeOnLoads.json"].iter().all(|p|
            fs::read_to_string(data.join(p)).is_ok_and(|s| s.contains("CasualtiesLoader")));
    let bepinex = root.join("BepInEx/core/BepInEx.Preloader.dll").is_file()
        && root.join("winhttp.dll").is_file();
    game.loader = match (cml,bepinex) {
        (true,true) => "冲突",
        (true,false) => "CML",
        (false,true) => "BepInEx",
        _ => "",
    }.to_string();
    game.mods = packs::list(game);
}

fn steam_game(dirs: &[PathBuf], id: &str) -> Game {
    let mut game = Game {
        id: id.into(), name: if id==APP_IDS[0] {"Steam 正式版"} else {"Steam 试玩版"}.into(),
        path: None, build: String::new(), loader: String::new(), progress: None, mods: vec![],
    };
    for dir in dirs {
        let Ok(acf)=fs::read_to_string(dir.join(format!("appmanifest_{id}.acf"))) else {continue};
        let value = |key:&str| field(&acf, key).next().unwrap_or("");
        let total=value("BytesToDownload").parse::<u64>().unwrap_or(0);
        let done=value("BytesDownloaded").parse::<u64>().unwrap_or(0);
        if total>done && value("StateFlags")!="4" {
            game.progress=Some((done.saturating_mul(100)/total) as u32);
        }
        let install = value("installdir");
        if !crate::safe_name(install) {continue}
        let path=dir.join("common").join(install);
        if !is_game(&path) {continue}
        // Steam 在游戏已安装且有待更新补丁时也会给出下载字节数。
        // 完整的本地游戏优先，更新交由 Steam 在启动时处理。
        game.progress=None;
        game.path=Some(path);
        game.build=value("buildid").into();
        inspect(&mut game);
        break
    }
    game
}

pub fn inventory(local: &[PathBuf]) -> Vec<Game> {
    let dirs=libraries();
    let mut games=APP_IDS.iter().map(|id|steam_game(&dirs,id)).collect::<Vec<_>>();
    let portable=crate::portable::adjacent();
    if let Some((path,name,id))=portable.clone(){
        let mut game=Game{id,name,path:Some(path),build:String::new(),loader:String::new(),progress:None,mods:vec![]};
        inspect(&mut game);games.insert(0,game)
    }
    for (i,root) in local.iter().enumerate() {
        if portable.as_ref().is_some_and(|(p,_,_)|p==root){continue}
        if !is_game(root) {continue}
        let mut game=Game {id:format!("local-{i}"),name:root.file_name().unwrap_or_default().to_string_lossy().into_owned(),
            path:Some(root.to_owned()),build:String::new(),loader:String::new(),progress:None,mods:vec![]};
        if root.file_name().is_some_and(|n|n=="Game"){
            if let Some(dir)=root.parent().filter(|dir|dir.join("cu-pack.json").is_file()){
                game.name=dir.file_name().unwrap_or_default().to_string_lossy().into_owned();
            }
        }
        inspect(&mut game);
        games.push(game);
    }
    games
}

pub fn import_depot(id:&str,label:&str)->Res<Option<PathBuf>>{
    let depot=match id{"4576490"=>"4576491","4576510"=>"4576511",_=>return Err("不支持的 Steam 版本。".into())};
    if label.is_empty() || label.len()>20 || !label.bytes().all(|c|c.is_ascii_digit()){return Err("历史版本编号无效。".into())}
    let src=libraries().into_iter().map(|dir|dir.join(format!("content/app_{id}/depot_{depot}")))
        .find(|p|is_game(p)).ok_or("还没有找到已下载的历史版本，请等待 Steam 控制台显示下载完成。")?;
    let Some(parent)=rfd::FileDialog::new().set_title("将已下载的历史构建复制到独立位置").pick_folder() else{return Ok(None)};
    if parent.canonicalize()?.starts_with(src.canonicalize()?) {return Err("不能安装到下载目录内部。".into())}
    let dest=parent.join(format!("CU-{id}-{label}"));
    if dest.try_exists()?{return Err("该位置已有这个版本，请更换目录。".into())}
    let stage=tempfile::tempdir_in(&parent)?;
    let copy=stage.path().join("game");
    crate::saves::copy_tree(&src,&copy,20,&mut (3u64<<30))?;
    if !is_game(&copy){return Err("下载未完成。".into())}
    fs::rename(copy,&dest)?;
    Ok(Some(dest))
}

pub fn check_stopped() -> Res<()> {
    if running_pid()?.is_some(){return Err("游戏正在运行，请先退出《未知伤亡》。".into())}
    Ok(())
}
pub(crate) fn running_pid() -> Res<Option<u32>> {
    // 只读取进程列表，避免游戏运行时移动正在加载的插件。
    unsafe {
        let handle=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
        if handle==INVALID_HANDLE_VALUE {return Err("无法检查游戏进程，请稍后重试。".into())}
        let mut entry:PROCESSENTRY32W=std::mem::zeroed();
        entry.dwSize=std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut ok=Process32FirstW(handle,&mut entry);
        let mut found=None;
        while ok!=0 {
            let len=entry.szExeFile.iter().position(|&ch|ch==0).unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..len]).eq_ignore_ascii_case(GAME_EXE) {
                found=Some(entry.th32ProcessID); break
            }
            ok=Process32NextW(handle,&mut entry);
        }
        CloseHandle(handle);
        Ok(found)
    }
}

#[derive(Default,serde::Deserialize)]
#[serde(default)]
pub struct Options {
    direct:bool, screen:String, width:u32, height:u32, graphics:String, extra:String,
}

impl Options {
    fn args(&self)->Res<Vec<String>> {
        let mut args:Vec<String>=vec![];
        match self.screen.as_str() {
            "fullscreen"=>args.extend(["-screen-fullscreen".into(),"1".into()]),
            "window"|"borderless"=>{
                args.extend(["-screen-fullscreen".into(),"0".into()]);
                if self.screen=="borderless" {args.push("-popupwindow".into())}
            }
            _=>{}
        }
        if self.width!=0 || self.height!=0 {
            if !(640..=16384).contains(&self.width) || !(360..=8640).contains(&self.height){
                return Err("请检查分辨率，最小为 640 × 360。".into())
            }
            args.extend(["-screen-width".into(),self.width.to_string(),"-screen-height".into(),self.height.to_string()])
        }
        match self.graphics.as_str(){
            "d3d11"|"d3d12"|"vulkan"|"glcore"=>args.push(format!("-force-{}",self.graphics)),_=>{}
        }
        if self.extra.len()>2048 || self.extra.contains('\0') {return Err("自定义参数过长或包含无效字符。".into())}
        let mut quoted=false;
        let mut token=String::new();
        for c in self.extra.chars(){
            if c=='"' {quoted=!quoted;}
            else if !quoted && c.is_whitespace() {
                if !token.is_empty(){args.push(std::mem::take(&mut token))}
            } else {token.push(c)}
        }
        if quoted {return Err("启动参数里有未闭合的双引号。".into())}
        if !token.is_empty(){args.push(token)}
        Ok(args)
    }
}

pub fn launch(game:&Game, options:Options)->Res<Option<std::process::Child>>{
    let root=game.root()?;
    let args=options.args()?;
    if APP_IDS.contains(&game.id.as_str()) && !options.direct {
        if args.is_empty(){open::that(format!("steam://rungameid/{}",game.id))?;}
        else {
            let exe=reg_steam().ok_or("未找到 Steam 客户端。")?.join("steam.exe");
            Command::new(exe).arg("-applaunch").arg(&game.id).args(args).spawn()?;
        }
        Ok(None)
    } else {Ok(Some(Command::new(root.join(GAME_EXE)).args(args).current_dir(root).spawn()?))}
}
pub fn act(game:&Game, action:&str) -> Res<()> {
    let steam=APP_IDS.contains(&game.id.as_str());
    match action {
        "install" if steam && game.path.is_none() => open::that(format!("steam://install/{}",game.id))?,
        "store" if steam => open::that(format!("https://store.steampowered.com/app/{}/",game.id))?,
        "folder" => open::that(game.root()?)?,
        "saves"|"log"=>{
            let mut path=PathBuf::from(std::env::var_os("USERPROFILE").ok_or("找不到用户目录。")?)
                .join("AppData/LocalLow/Orsoniks/CasualtiesUnknown");
            if action=="log" {path.push("Player.log")}
            if !path.exists() {return Err("请先运行一次游戏以创建存档和日志。".into())}
            open::that(path)?;
        }
        "plugins" => {
            let dir=game.plugins()?;
            if !dir.is_dir() {return Err("尚未创建模组目录，安装第一个模组后即可打开。".into())}
            open::that(dir)?;
        },
        _ => return Err("此版本不支持该操作。".into())
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn installed_game_with_pending_patch_is_playable() {
        let tmp=tempfile::tempdir().unwrap();
        let path=tmp.path().join("common/Test Game");
        fs::write(tmp.path().join("appmanifest_4576490.acf"),
            "\"StateFlags\" \"6\"\n\"installdir\" \"Test Game\"\n\"BytesToDownload\" \"2005840\"\n\"BytesDownloaded\" \"0\"").unwrap();
        let roots=[tmp.path().to_owned()];
        assert_eq!(steam_game(&roots,APP_IDS[0]).progress,Some(0));
        fs::create_dir_all(path.join("CasualtiesUnknown_Data")).unwrap();
        fs::write(path.join(GAME_EXE),[]).unwrap();
        fs::write(path.join("UnityPlayer.dll"),[]).unwrap();
        let installed=steam_game(&roots,APP_IDS[0]);
        assert_eq!(installed.path,Some(path));
        assert_eq!(installed.progress,None);
    }
    #[test]
    fn custom_args_preserve_paths(){
        let opt=Options{extra:r#"-logFile "H:\my folder\player.log""#.into(),screen:"window".into(),..Default::default()};
        assert_eq!(opt.args().unwrap(),vec!["-screen-fullscreen","0","-logFile",r"H:\my folder\player.log"]);
        assert!(Options{width:1920,..Default::default()}.args().is_err());
    }
    #[test]
    fn parses_library_with_spaces() {
        let data=" \t\"path\"\t\"H:\\\\Steam Library\"\n \"path\" \"F:\\\\steam\"";
        assert_eq!(field(data,"path").collect::<Vec<_>>(),vec![r"H:\\Steam Library",r"F:\\steam"]);
    }
    #[test]
    fn reports_real_versions_without_launching() {
        for game in inventory(&[]) {
            println!("{} {:?} {} {} mods={}",game.name,game.path,game.build,game.loader,game.mods.len());
        }
    }
}
