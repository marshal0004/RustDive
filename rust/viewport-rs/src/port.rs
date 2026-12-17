//! The Rust port of `src/viewport.mjs`: capture rounds inward, never sampling
//! a row outside the selection; the panel mask grows by 4/8px.

#![forbid(unsafe_code)]

use crate::js;
use serde_json::Value;

const RESELECT: &str = "请重新框选屏幕区域";
const RATIO_CHANGED: &str = "屏幕比例已改变，请重新选取区域";
const INVALID_SIZE: &str = "无效的屏幕尺寸";

/// `v == null`: `undefined` or `null` (the wire encodes `undefined` as a marker).
fn is_nullish(v: &Value) -> bool {
    v.is_null() || js::is_undefined(v)
}

/// A number through the wire; `NaN` where JS reads `undefined` (arithmetic follows).
fn num(v: Option<&Value>) -> f64 {
    v.and_then(js::as_number).unwrap_or(f64::NAN)
}

/// `Number.isSafeInteger`.
fn is_safe_integer(v: &Value) -> bool {
    matches!(js::as_number(v), Some(n) if n.fract() == 0.0 && n.abs() <= 9_007_199_254_740_991.0)
}

/// `{ ...value }`: own enumerable properties in order; arrays/strings by index.
fn spread(value: &Value) -> Value {
    let mut out = serde_json::Map::new();
    match value {
        Value::Object(map) => out.extend(map.iter().map(|(k, v)| (k.clone(), v.clone()))),
        Value::Array(items) => out.extend(
            items
                .iter()
                .enumerate()
                .map(|(i, v)| (i.to_string(), v.clone())),
        ),
        Value::String(_) => {
            if let Some(units) = js::string_units(value) {
                out.extend(
                    units
                        .iter()
                        .enumerate()
                        .map(|(i, u)| (i.to_string(), js::utf16_string(&[*u]))),
                )
            }
        }
        _ => {}
    }
    Value::Object(out)
}

/// JS `Math.min(a, b, c)`: a NaN argument wins over every other argument.
fn math_min3(a: f64, b: f64, c: f64) -> f64 {
    if a.is_nan() || b.is_nan() || c.is_nan() {
        return f64::NAN;
    }
    a.min(b).min(c)
}

/// Port of `viewport` (`src/viewport.mjs:2`).
pub fn viewport(bounds: Value, selection: Value) -> Result<Value, String> {
    if is_nullish(&selection) {
        return Ok(spread(&bounds));
    }
    if !selection.is_object() || selection.is_array() {
        return Err(RESELECT.to_string());
    }
    let field = |k: &str| selection.get(k).cloned().unwrap_or_else(js::undefined);
    let (x, y, width, height) = (field("x"), field("y"), field("width"), field("height"));
    let n = |v: &Value| js::as_number(v).unwrap_or(f64::NAN);
    let (xf, yf, wf, hf) = (n(&x), n(&y), n(&width), n(&height));
    let safe = [(&x, xf), (&y, yf), (&width, wf), (&height, hf)]
        .iter()
        .all(|(v, _)| is_safe_integer(v));
    if !safe {
        return Err(RESELECT.to_string());
    }
    // `x + width > bounds.width`: a missing bound is `undefined`, and comparing
    // against it is false, so it never rejects on its own.
    let exceeds = |sum: f64, bound: &Value| matches!(js::as_number(bound), Some(b) if sum > b);
    if xf < 0.0
        || yf < 0.0
        || wf < 120.0
        || hf < 80.0
        || exceeds(xf + wf, bounds.get("width").unwrap_or(&Value::Null))
        || exceeds(yf + hf, bounds.get("height").unwrap_or(&Value::Null))
    {
        return Err(RESELECT.to_string());
    }
    // The sums are returned raw, `undefined + n` included.
    Ok(serde_json::json!({
        "x": js::number(num(bounds.get("x")) + xf),
        "y": js::number(num(bounds.get("y")) + yf),
        "width": width,
        "height": height,
    }))
}

/// Port of `frameLayout` (`src/viewport.mjs:19`).
pub fn frame_layout(arg0: Value, video_width: Value, video_height: Value) -> Result<Value, String> {
    if is_nullish(&arg0) {
        // `const { display, region, panel } = null` in Node.
        let what = if arg0.is_null() {
            "object null' as it is null"
        } else {
            "undefined' as it is undefined"
        };
        return Err(format!(
            "TypeError: Cannot destructure property 'display' of '{what}."
        ));
    }
    let display = arg0.get("display").cloned().unwrap_or_else(js::undefined);
    let rect = viewport(
        display.clone(),
        arg0.get("region").cloned().unwrap_or_else(js::undefined),
    )?;
    let panel = arg0.get("panel").cloned().unwrap_or_else(js::undefined);
    let (dw, dh) = (num(display.get("width")), num(display.get("height")));
    let (vw, vh) = (
        js::as_number(&video_width).unwrap_or(f64::NAN),
        js::as_number(&video_height).unwrap_or(f64::NAN),
    );
    // `display?.width > 0 && display?.height > 0 && isFinite(videoWidth) && ...`
    if !(dw > 0.0 && dh > 0.0 && vw.is_finite() && vh.is_finite()) {
        return Err(RATIO_CHANGED.to_string());
    }
    let (sx, sy) = (vw / dw, vh / dh);
    if !(sx > 0.0 && sy > 0.0 && ((sx / sy) - 1.0).abs() < 0.01) {
        return Err(RATIO_CHANGED.to_string());
    }
    let (rect_x, rect_y) = (num(rect.get("x")), num(rect.get("y")));
    let (rect_w, rect_h) = (num(rect.get("width")), num(rect.get("height")));
    let (dx, dy) = (num(display.get("x")), num(display.get("y")));
    // Round the capture inward. Never sample an extra row outside the selection.
    let x = ((rect_x - dx) * sx).ceil();
    let y = ((rect_y - dy) * sy).ceil();
    let w = ((rect_x + rect_w - dx) * sx).floor() - x;
    let h = ((rect_y + rect_h - dy) * sy).floor() - y;
    let scale = math_min3(1440.0 / w, 960.0 / h, 1.0);
    let (width, height) = (js::math_round(w * scale), js::math_round(h * scale));
    // JS `!width`: 0, -0 and NaN are all falsy.
    if width == 0.0 || width.is_nan() || height == 0.0 || height.is_nan() {
        return Err(INVALID_SIZE.to_string());
    }
    if is_nullish(&panel) {
        // `panel.x` on null/undefined, reached only past the size check as in the source.
        let what = if panel.is_null() { "null" } else { "undefined" };
        return Err(format!(
            "TypeError: Cannot read properties of {what} (reading 'x')"
        ));
    }
    let (px, py) = (num(panel.get("x")), num(panel.get("y")));
    let (pw, ph) = (num(panel.get("width")), num(panel.get("height")));
    Ok(serde_json::json!({
        "source": [js::number(x), js::number(y), js::number(w), js::number(h)],
        "width": js::number(width),
        "height": js::number(height),
        "mask": [
            js::number((((px - dx) * sx - x) * scale).floor() - 4.0),
            js::number((((py - dy) * sy - y) * scale).floor() - 4.0),
            js::number((pw * sx * scale).ceil() + 8.0),
            js::number((ph * sy * scale).ceil() + 8.0),
        ],
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_workspace_test_contracts() {
        let display = serde_json::json!({"x": -100, "y": 20, "width": 1440, "height": 900});
        let region = serde_json::json!({"x": 180, "y": 110, "width": 740, "height": 580});
        let panel = serde_json::json!({"x": 120, "y": 150, "width": 400, "height": 120});
        assert_eq!(
            viewport(display.clone(), region.clone()).unwrap(),
            serde_json::json!({"x": 80, "y": 130, "width": 740, "height": 580})
        );
        let d = serde_json::json!({"display": display, "region": region, "panel": panel});
        assert_eq!(
            frame_layout(d.clone(), serde_json::json!(1440), serde_json::json!(900)).unwrap(),
            serde_json::json!({"source": [180, 110, 740, 580], "width": 740, "height": 580, "mask": [36, 16, 408, 128]})
        );
        assert_eq!(
            frame_layout(d, serde_json::json!(2880), serde_json::json!(1800))
                .unwrap()
                .get("source")
                .unwrap(),
            &serde_json::json!([360, 220, 1480, 1160])
        );
        let bad_ratio = serde_json::json!({"display": {"x": 0, "y": 0, "width": 1440, "height": 900},
            "region": {"x": 0, "y": 0, "width": 740, "height": 580}, "panel": {"x": 10, "y": 10, "width": 10, "height": 10}});
        assert_eq!(
            frame_layout(bad_ratio, serde_json::json!(800), serde_json::json!(600)),
            Err(RATIO_CHANGED.to_string())
        );
        let bounds = serde_json::json!({"x": 0, "y": 0, "width": 1440, "height": 900});
        assert!(viewport(bounds.clone(), serde_json::json!([0, 0, 200, 200])).is_err());
        assert!(
            viewport(
                bounds,
                serde_json::json!({"x": 0.2, "y": 0, "width": 200, "height": 200})
            )
            .is_err()
        );
    }
}
