use crate::Res;
use std::{fs,io::Write,path::PathBuf,ptr::{null,null_mut}};
use tauri::{AppHandle,Manager};
use windows_sys::Win32::{Foundation::LocalFree,Security::Cryptography::{CryptProtectData,CryptUnprotectData,CRYPT_INTEGER_BLOB,CRYPTPROTECT_UI_FORBIDDEN}};

pub(crate) fn transform(input:&[u8],seal:bool)->Res<Vec<u8>>{
    if input.is_empty() || input.len()>16384{return Err("密钥格式不正确。".into())}
    let data=CRYPT_INTEGER_BLOB{cbData:input.len() as u32,pbData:input.as_ptr().cast_mut()};
    let mut out=CRYPT_INTEGER_BLOB{cbData:0,pbData:null_mut()};
    // 不使用机器范围标志，密文只交给当前 Windows 用户的 DPAPI。
    unsafe {
        let ok=if seal{
            CryptProtectData(&data,null(),null(),null(),null(),CRYPTPROTECT_UI_FORBIDDEN,&mut out)
        }else{
            CryptUnprotectData(&data,null_mut(),null(),null(),null(),CRYPTPROTECT_UI_FORBIDDEN,&mut out)
        };
        if ok==0{return Err("Windows 无法处理本机凭据，请重新连接账号。".into())}
        let bytes=std::slice::from_raw_parts(out.pbData,out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Ok(bytes)
    }
}
fn file(app:&AppHandle)->Res<PathBuf>{Ok(app.path().app_local_data_dir()?.join("nexus.dpapi"))}
pub fn load(app:&AppHandle)->Res<String>{
    let p=file(app)?;
    if !p.try_exists()?{return Err("请在设置中连接 Nexus Mods。".into())}
    String::from_utf8(transform(&fs::read(p)?,false)?).map_err(|_|"无法读取当前账号。".into())
}
pub fn update(app:&AppHandle,key:Option<String>)->Res<bool>{
    let p=file(app)?;
    if let Some(raw)=key{
        let key=raw.trim();
        if key.is_empty(){
            if p.try_exists()?{fs::remove_file(p)?}
            return Ok(false)
        }
        validate(key)?;
        let dir=p.parent().ok_or("无法访问本地配置目录。")?;
        fs::create_dir_all(dir)?;
        let mut tmp=tempfile::NamedTempFile::new_in(dir)?;
        tmp.write_all(&transform(key.as_bytes(),true)?)?;
        tmp.persist(p)?;
    }
    Ok(load(app).is_ok())
}
fn validate(key:&str)->Res<()>{
    let resp=crate::transfer::client()?.get("https://api.nexusmods.com/v1/users/validate.json")
        .header("apikey",key).header("application-name","CU Launcher").header("application-version",env!("CARGO_PKG_VERSION"))
        .timeout(std::time::Duration::from_secs(15)).send().map_err(|_|"无法连接 N 网进行验证。")?;
    if !resp.status().is_success(){return Err(format!("N 网未通过密钥验证（HTTP {}）。",resp.status().as_u16()).into())}
    Ok(())
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn dpapi_roundtrip(){
        let v=transform(b"temporary fixture",true).unwrap();
        assert_ne!(v,b"temporary fixture");
        assert_eq!(transform(&v,false).unwrap(),b"temporary fixture");
    }
    #[test]
    #[ignore="只验证当前用户的 N 网凭据，绝不输出账号或密钥"]
    fn account_check(){
        let p=PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap()).join("com.cu.launcher/nexus.dpapi");
        if p.is_file(){let key=String::from_utf8(transform(&fs::read(p).unwrap(),false).unwrap()).unwrap();validate(&key).unwrap();}
    }
}
