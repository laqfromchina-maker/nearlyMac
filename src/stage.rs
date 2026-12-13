//! Visible islands and live DWM thumbnails for the Stage Manager shelf.
//! Keep all clipping in physical pixels, limited to a narrow strip at left.
use crate::{
    system::{self, WindowKey},
    thumbnail::{self, Rect, Thumbnail},
};
use serde_json::Value;
use windows_sys::Win32::Foundation::HWND;

#[derive(Default)]
pub(crate) struct Shelf {
    pub boxes: Vec<Rect>,
    views: Vec<(WindowKey, Thumbnail, Rect)>,
}
fn fit([l, t, r, b]: Rect, [w, h]: [i32; 2]) -> Rect {
    let s = (f64::from(r - l) / f64::from(w)).min(f64::from(b - t) / f64::from(h));
    let width = (s * f64::from(w)).round().max(1.) as i32;
    let height = (s * f64::from(h)).round().max(1.) as i32;
    let x = l + (r - l - width) / 2;
    let y = t + (b - t - height) / 2;
    [x, y, x + width, y + height]
}

impl Shelf {
    pub fn clear(&mut self) {
        self.views.clear();
        self.boxes.clear();
    }
    pub fn count(&self) -> usize {
        self.views.len()
    }
    pub fn apply(&mut self, dest: HWND, values: &Value, scale: f64, limits: Rect) {
        let Some(list) = values.as_array() else {
            self.clear();
            return;
        };
        self.boxes.clear();
        let mut old = std::mem::take(&mut self.views);
        for v in list.iter().take(4) {
            let Some(area) = crate::edges::css_rect(v, scale, limits) else {
                continue;
            };
            self.boxes.push(area);
            let Some(id) = v["id"].as_str().filter(|s| s.starts_with("win-")) else {
                continue;
            };
            let Some(to) = crate::edges::css_rect(&v["thumb"], scale, area) else {
                continue;
            };
            let Some(key) = system::app_window(id) else {
                continue;
            };
            let source = key.hwnd as HWND;
            if !thumbnail::permitted(source) {
                continue;
            }
            let prior = old.iter().position(|(k, _, _)| *k == key);
            let mut view = if let Some(index) = prior {
                old.swap_remove(index).1
            } else if let Some(view) = Thumbnail::register(dest, source) {
                view
            } else {
                continue;
            };
            let bounds = fit(to, view.size);
            if view.show(bounds, None, 255) {
                self.views.push((key, view, bounds));
            }
        }
    }
    pub fn retain_live(&mut self) {
        self.views
            .retain(|(key, _, _)| key.valid() && thumbnail::permitted(key.hwnd as HWND));
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn previews_fit_both_portrait_and_panorama() {
        assert_eq!(fit([10, 8, 210, 108], [1280, 640]), [10, 8, 210, 108]);
        assert_eq!(fit([10, 8, 210, 108], [500, 1000]), [85, 8, 135, 108]);
        assert_eq!(fit([10, 8, 210, 108], [2048, 512]), [10, 33, 210, 83]);
    }
    #[test]
    fn shelf_is_bounded_even_for_invalid_geometry() {
        let mut shelf = Shelf::default();
        let v = serde_json::json!({"x":-10,"y":0,"w":10000,"h":4000});
        shelf.apply(
            std::ptr::null_mut(),
            &Value::Array(vec![v; 10]),
            1.5,
            [0, 44, 300, 1820],
        );
        assert_eq!(shelf.boxes, [[0, 44, 300, 1820]; 4]);
        shelf.clear();
        assert!(shelf.boxes.is_empty());
    }
}
