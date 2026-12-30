use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime, Wry};

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("mobile-overlay")
        .setup(|app, api| {
            let plugin =
                api.register_android_plugin("ru.awiex.yandexmusic.beta", "MusicOverlayPlugin")?;
            app.manage(plugin);
            Ok(())
        })
        .build()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OverlayRequest<'a> {
    url: &'a str,
    oauth: bool,
    navigation_script: Option<&'static str>,
}

#[derive(Deserialize)]
struct OverlayResponse {
    callback: Option<String>,
}

pub async fn show(app: &AppHandle, url: &str, oauth: bool) -> Result<Option<String>, String> {
    let result: OverlayResponse = app
        .state::<PluginHandle<Wry>>()
        .run_mobile_plugin_async(
            "showOverlay",
            OverlayRequest {
                url,
                oauth,
                navigation_script: None,
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(result.callback)
}

#[allow(dead_code)]
pub async fn close(app: &AppHandle) -> Result<(), String> {
    let _: serde_json::Value = app
        .state::<PluginHandle<Wry>>()
        .run_mobile_plugin_async("closeOverlay", ())
        .await
        .map_err(|error| error.to_string())?;
    Ok(())
}
