//! Exact, offline routes only. The settings grid never needs the full 6K files.
pub fn image(path: &str) -> Option<(&'static str, &'static [u8])> {
    macro_rules! collections {
        (pairs: $($id:literal),+; guangyu: $($n:literal),+) => {
            match path {
                $(
                    concat!("/wall/", $id, ".svg") => Some(("image/svg+xml", include_bytes!(
                        concat!("../assets/wallpapers/", $id, ".svg")
                    ))),
                    concat!("/wall/", $id, "-dark.svg") => Some(("image/svg+xml", include_bytes!(
                        concat!("../assets/wallpapers/", $id, "-dark.svg")
                    ))),
                )+
                $(
                    concat!("/wall/guangyu-", $n, ".png") => Some(("image/png", include_bytes!(
                        concat!("../assets/guangyu/", $n, ".png")
                    ))),
                    concat!("/wall/guangyu-", $n, ".jpg") => Some(("image/jpeg", include_bytes!(
                        concat!("../assets/guangyu/thumbs/", $n, ".jpg")
                    ))),
                )+
                _ => None,
            }
        };
    }

    collections!(
        pairs: "prism", "islands", "silk", "alpine";
        guangyu: "01", "02", "03", "04", "05", "06", "07", "08"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn public_wallpaper_pairs_are_embedded_and_offline() {
        for id in ["prism", "islands", "silk", "alpine"] {
            for mode in ["", "-dark"] {
                let key = format!("/wall/{id}{mode}.svg");
                let (mime, data) = image(&key).unwrap();
                assert_eq!(mime, "image/svg+xml");
                let svg = std::str::from_utf8(data).unwrap();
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

    #[test]
    fn guangyu_has_eight_6k_originals_and_lightweight_previews() {
        for n in 1..=8 {
            let (mime, png) = image(&format!("/wall/guangyu-{n:02}.png")).unwrap();
            assert_eq!(mime, "image/png");
            assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
            assert_eq!(&png[12..16], b"IHDR");
            assert_eq!(&png[16..20], &6016u32.to_be_bytes());
            assert_eq!(&png[20..24], &3384u32.to_be_bytes());
            let (mime, jpg) = image(&format!("/wall/guangyu-{n:02}.jpg")).unwrap();
            assert_eq!(mime, "image/jpeg");
            assert!(jpg.starts_with(b"\xff\xd8") && jpg.len() < 150_000);
        }
        for path in [
            "/wall/guangyu-09.png",
            "/wall/guangyu-01.svg",
            "/wall/../guangyu/01.png",
        ] {
            assert!(image(path).is_none());
        }
    }
}
