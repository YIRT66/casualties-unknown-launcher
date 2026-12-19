use crate::{run, transfer, Reply, Res};
use serde_json::Value;
use std::{io::Read, time::Duration};

fn request(text: &str, source:&str, target:&str) -> Res<String> {
    let allowed=["en","ru","zh-CN","zh-TW"];
    if !allowed.contains(&source) || !allowed.contains(&target) || source==target {
        return Err("不支持的翻译语言。".into());
    }
    let pair=format!("{source}|{target}");
    if text.is_empty() || text.len() > 500 || text.contains("://") || text.contains('\\') {
        return Err("待翻译的文字无效。".into());
    }
    let response = transfer::client()?
        .get("https://api.mymemory.translated.net/get")
        .query(&[("langpair",pair.as_str()), ("q",text)])
        .timeout(Duration::from_secs(12))
        .send().and_then(|r| r.error_for_status())
        .map_err(|_| "翻译服务暂时不可用，请稍后重试。")?;
    let data: Value = serde_json::from_reader(response.take(256 * 1024))?;
    if data["quotaFinished"] == true || data["responseStatus"] == 429 {
        return Err("今日在线翻译额度已用完，仍可使用本地词典。".into());
    }
    if data["responseStatus"] != 200 {
        return Err("翻译服务暂时不可用。".into());
    }
    // 优先选择与原句一致的机器翻译，避免把模糊匹配的社区片段当作整句译文。
    let machine=data["matches"].as_array().and_then(|rows|rows.iter().find(|row|{
        row["segment"].as_str().is_some_and(|s|s.trim().eq_ignore_ascii_case(text.trim()))
        && (row["created-by"]=="MT!" || row["quality"].as_u64().unwrap_or(0)>=70)
    })).and_then(|row|row["translation"].as_str());
    let output = machine.or_else(||data["responseData"]["translatedText"].as_str())
        .filter(|s| !s.trim().is_empty() && s.len() < 8192)
        .ok_or("未返回有效译文。")?;
    Ok(output.to_owned())
}

#[tauri::command]
pub async fn translate_public(text: String, source:String, target:String) -> Reply<String> {
    run(move || request(&text,&source,&target)).await
}

#[tauri::command]
pub async fn microsoft_translate(text:String, target:String)->Reply<String>{
    run(move||{
        if text.is_empty()||text.len()>500||text.contains("://")||text.contains('\\')||!matches!(target.as_str(),"zh-CN"|"zh-TW"|"en"|"ru"){
            return Err("待翻译的文字无效。".into())
        }
        let base=crate::distribution::translation_server()?;
        let response=crate::distribution::client()?.post(format!("{base}/v1/translate"))
            .timeout(Duration::from_secs(18)).header("Content-Type","application/json")
            .body(serde_json::json!({"text":text,"target":target}).to_string())
            .send().map_err(|_|"无法连接微软翻译服务。")?;
        match response.status().as_u16(){
            200=>{},
            429=>return Err("微软翻译额度已用完，请稍后重试。".into()),
            _=>return Err("微软翻译未启用或不可用，请切换到 MyMemory。".into())
        }
        let data:Value=serde_json::from_reader(response.take(32768))?;
        Ok(data["text"].as_str().filter(|s|!s.trim().is_empty()).ok_or("未返回有效译文。")?.to_owned())
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_invalid_input() {
        for value in ["", "https://example.org", r"C:\Game\settings.ini", &"x".repeat(501)] {
            assert!(request(value,"en","zh-CN").is_err())
        }
    }
    #[test]
    #[ignore = "连接 MyMemory 测试公开示例"]
    fn public_translation() -> Res<()> {
        let result = request("This mod adds new items to the game.","en","zh-CN")?;
        assert!(result.contains("游戏"), "{result}");
        assert!(request("Download the game.","en","ru")?.chars().any(|c| ('А'..='я').contains(&c)));
        assert!(request("Скачать игру.","ru","en")?.chars().any(|c|c.is_ascii_alphabetic()));
        Ok(())
    }
}
