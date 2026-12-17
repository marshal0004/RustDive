//! JS bindings for `src/viewport.mjs`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use wasm_bindgen::prelude::*;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;

/// `viewport`.
fn viewport_inner(bounds: String, selection: String) -> Result<String, String> {
    let bounds = crate::js::from_json(&bounds)?;
    let selection = crate::js::from_json(&selection)?;
    let out = port::viewport(bounds, selection)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "viewport")]
pub fn viewport(bounds: String, selection: String) -> Result<String, JsError> {
    crate::viewport_inner(bounds, selection).map_err(|e| JsError::new(&e))
}

/// `frameLayout`.
fn frame_layout_inner(
    arg0: String,
    video_width: String,
    video_height: String,
) -> Result<String, String> {
    let arg0 = crate::js::from_json(&arg0)?;
    let video_width = crate::js::from_json(&video_width)?;
    let video_height = crate::js::from_json(&video_height)?;
    let out = port::frame_layout(arg0, video_width, video_height)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "frameLayout")]
pub fn frame_layout(
    arg0: String,
    video_width: String,
    video_height: String,
) -> Result<String, JsError> {
    crate::frame_layout_inner(arg0, video_width, video_height).map_err(|e| JsError::new(&e))
}

// ---- the binary wire ------------------------------------------------------------------------

thread_local! {
    static WIRE_IN: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    static WIRE_OUT: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// This module's memory, where `index.cjs` reads and writes the wire buffers.
#[wasm_bindgen(js_name = "rustAnythingWireMemory")]
pub fn rust_anything_wire_memory() -> JsValue {
    wasm_bindgen::memory()
}

/// The address of an argument buffer of `len` bytes.
#[wasm_bindgen(js_name = "rustAnythingWireIn")]
pub fn rust_anything_wire_in(len: u32) -> u32 {
    WIRE_IN.with(|b| {
        let mut b = b.borrow_mut();
        b.resize(len as usize, 0);
        b.as_mut_ptr() as usize as u32
    })
}

/// The address of the last result.
#[wasm_bindgen(js_name = "rustAnythingWireOut")]
pub fn rust_anything_wire_out() -> u32 {
    WIRE_OUT.with(|b| b.borrow().as_ptr() as usize as u32)
}

/// Reads `len` argument bytes, runs `f`, and keeps its result for `rustAnythingWireOut`.
fn wire_io(
    len: u32,
    f: impl FnOnce(&mut wire::Reader, &mut wire::Writer) -> Result<(), String>,
) -> Result<u32, JsError> {
    let input = WIRE_IN.with(|b| std::mem::take(&mut *b.borrow_mut()));
    let mut w = wire::Writer::default();
    let result = f(
        &mut wire::Reader::new(&input[..(len as usize).min(input.len())]),
        &mut w,
    );
    WIRE_IN.with(|b| *b.borrow_mut() = input);
    match result {
        // A result of another shape than the TS type: JS runs the call through JSON.
        Err(e) if e.starts_with(wire::MISMATCH) => return Ok(u32::MAX),
        other => other.map_err(|e| JsError::new(&e))?,
    }
    let n = w.0.len();
    WIRE_OUT.with(|b| *b.borrow_mut() = w.0);
    Ok(u32::try_from(n).unwrap_or(u32::MAX))
}

static S_VIEWPORT_0: wire::Schema = wire::Schema::Dyn;
static S_VIEWPORT_1: wire::Schema = wire::Schema::Dyn;
static S_VIEWPORT_OUT: wire::Schema = wire::Schema::Dyn;

/// `viewport` over the binary wire.
#[wasm_bindgen(js_name = "viewportWire")]
pub fn viewport_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let bounds: serde_json::Value = wire::read_value(r, &S_VIEWPORT_0)?;
        let selection: serde_json::Value = wire::read_value(r, &S_VIEWPORT_1)?;
        let out = &port::viewport(bounds, selection)?;
        wire::write_value(w, out, &S_VIEWPORT_OUT)?;
        Ok(())
    })
}

static S_FRAME_LAYOUT_0: wire::Schema = wire::Schema::Dyn;
static S_FRAME_LAYOUT_1: wire::Schema = wire::Schema::Dyn;
static S_FRAME_LAYOUT_2: wire::Schema = wire::Schema::Dyn;
static S_FRAME_LAYOUT_OUT: wire::Schema = wire::Schema::Dyn;

/// `frameLayout` over the binary wire.
#[wasm_bindgen(js_name = "frameLayoutWire")]
pub fn frame_layout_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let arg0: serde_json::Value = wire::read_value(r, &S_FRAME_LAYOUT_0)?;
        let video_width: serde_json::Value = wire::read_value(r, &S_FRAME_LAYOUT_1)?;
        let video_height: serde_json::Value = wire::read_value(r, &S_FRAME_LAYOUT_2)?;
        let out = &port::frame_layout(arg0, video_width, video_height)?;
        wire::write_value(w, out, &S_FRAME_LAYOUT_OUT)?;
        Ok(())
    })
}
