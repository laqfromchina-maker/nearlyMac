use serde_json::{json, Value};
use windows::Win32::{
    Media::Audio::{
        eMultimedia, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator,
        MMDeviceEnumerator,
    },
    System::Com::{CoCreateInstance, CLSCTX_ALL},
};

// Called on the WebView2 STA. Acquire the current default device for every
// request so connecting a headset doesn't leave us controlling the old device.
pub fn volume(data: &Value) -> windows::core::Result<Value> {
    unsafe {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let device = devices.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
        let output: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None)?;
        if let Some(level) = data["level"].as_f64() {
            output.SetMasterVolumeLevelScalar(
                level.clamp(0., 100.) as f32 / 100.,
                std::ptr::null(),
            )?;
            if level > 0. && output.GetMute()?.as_bool() {
                output.SetMute(false, std::ptr::null())?;
            }
        }
        if let Some(mute) = data["mute"].as_bool() {
            output.SetMute(mute, std::ptr::null())?;
        }
        Ok(
            json!({"level": (100.*output.GetMasterVolumeLevelScalar()?).round(), "mute": output.GetMute()?.as_bool()}),
        )
    }
}
