//! Only our self-contained, bundled SVG scenes are served by the wall route.
pub fn image(path: &str) -> Option<&'static [u8]> {
    macro_rules! collections {
        ($($id:literal),+ $(,)?) => {
            match path {
                $(
                    concat!("/wall/", $id, ".svg") => Some(include_bytes!(
                        concat!("../assets/wallpapers/", $id, ".svg")
                    )),
                    concat!("/wall/", $id, "-dark.svg") => Some(include_bytes!(
                        concat!("../assets/wallpapers/", $id, "-dark.svg")
                    )),
                )+
                _ => None,
            }
        };
    }

    collections!("prism", "islands", "silk", "alpine")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn public_wallpaper_pairs_are_embedded_and_offline() {
        for id in ["prism", "islands", "silk", "alpine"] {
            for mode in ["", "-dark"] {
                let key = format!("/wall/{id}{mode}.svg");
                let svg = std::str::from_utf8(image(&key).unwrap()).unwrap();
                assert!(svg.contains("<svg") && svg.trim_end().ends_with("</svg>"));
                for blocked in [
                    "<script",
                    "<image",
                    "<foreignObject",
                    "url(http",
                    "href=\"http",
                ] {
                    assert!(!svg.contains(blocked), "{key} contains {blocked}");
                }
            }
        }
        for path in ["/wall/../wave.svg", "/wall/unknown.svg", "/wall/test.jpg"] {
            assert!(image(path).is_none());
        }
    }
}
