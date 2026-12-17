//! JS bindings for `src/canvas-state.mjs`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use wasm_bindgen::prelude::*;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;

/// `canvasGoal`.
fn canvas_goal_inner(request: String, initial: String) -> Result<String, String> {
    let request = crate::js::from_json(&request)?;
    let initial = crate::js::from_json(&initial)?;
    let out = port::canvas_goal(request, initial)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "canvasGoal")]
pub fn canvas_goal(request: String, initial: String) -> Result<String, JsError> {
    crate::canvas_goal_inner(request, initial).map_err(|e| JsError::new(&e))
}

/// `canvasGoalMet`.
fn canvas_goal_met_inner(arg0: String, current: String) -> Result<String, String> {
    let arg0 = crate::js::from_json(&arg0)?;
    let current = crate::js::from_json(&current)?;
    let out = port::canvas_goal_met(arg0, current)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "canvasGoalMet")]
pub fn canvas_goal_met(arg0: String, current: String) -> Result<String, JsError> {
    crate::canvas_goal_met_inner(arg0, current).map_err(|e| JsError::new(&e))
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

static S_CANVAS_GOAL_0: wire::Schema = wire::Schema::Dyn;
static S_CANVAS_GOAL_1: wire::Schema = wire::Schema::Dyn;
static S_CANVAS_GOAL_OUT: wire::Schema = wire::Schema::Dyn;

/// `canvasGoal` over the binary wire.
#[wasm_bindgen(js_name = "canvasGoalWire")]
pub fn canvas_goal_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let request: serde_json::Value = wire::read_value(r, &S_CANVAS_GOAL_0)?;
        let initial: serde_json::Value = wire::read_value(r, &S_CANVAS_GOAL_1)?;
        let out = &port::canvas_goal(request, initial)?;
        wire::write_value(w, out, &S_CANVAS_GOAL_OUT)?;
        Ok(())
    })
}

static S_CANVAS_GOAL_MET_0: wire::Schema = wire::Schema::Dyn;
static S_CANVAS_GOAL_MET_1: wire::Schema = wire::Schema::Dyn;
static S_CANVAS_GOAL_MET_OUT: wire::Schema = wire::Schema::Dyn;

/// `canvasGoalMet` over the binary wire.
#[wasm_bindgen(js_name = "canvasGoalMetWire")]
pub fn canvas_goal_met_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let arg0: serde_json::Value = wire::read_value(r, &S_CANVAS_GOAL_MET_0)?;
        let current: serde_json::Value = wire::read_value(r, &S_CANVAS_GOAL_MET_1)?;
        let out = &port::canvas_goal_met(arg0, current)?;
        wire::write_value(w, out, &S_CANVAS_GOAL_MET_OUT)?;
        Ok(())
    })
}
