//! The Rust port of `src/activity.mjs`: the token-count check of one run, kept in
//! memory with timings, action kinds and nothing a model said.

#![forbid(unsafe_code)]

use crate::js;
use serde_json::Value;

/// `Number.isSafeInteger`: an integer that fits exactly in a JS number.
fn is_safe_integer(n: f64) -> bool {
    n.fract() == 0.0 && n.abs() <= 2f64.powi(53) - 1.0
}

/// Port of `tokenCounts` (`src/activity.mjs:3`).
pub fn token_counts(usage: Value) -> Result<Value, String> {
    // `usage?.input_tokens ?? usage?.prompt_tokens`: `??` skips null and undefined only.
    let pick = |k1: &str, k2: &str| {
        for key in [k1, k2] {
            match usage.get(key) {
                Some(v) if !(v.is_null() || js::is_undefined(v)) => return Some(v.clone()),
                _ => {}
            }
        }
        None
    };
    let read = |v: Option<Value>| v.and_then(|v| js::as_number(&v));
    let input = read(pick("input_tokens", "prompt_tokens"));
    let output = read(pick("output_tokens", "completion_tokens"));
    // `input + output`: a missing side is undefined, and `undefined + n` is NaN.
    let (i, o) = (input.unwrap_or(f64::NAN), output.unwrap_or(f64::NAN));
    let sum = i + o;
    let ok =
        is_safe_integer(i) && i >= 0.0 && is_safe_integer(o) && o >= 0.0 && is_safe_integer(sum);
    if !ok {
        return Ok(Value::Null);
    }
    Ok(serde_json::json!({
        "input": js::number(i),
        "output": js::number(o),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_both_provider_namings_and_rejects_bad_numbers() {
        assert_eq!(
            token_counts(serde_json::json!({"input_tokens": 420, "output_tokens": 15})).unwrap(),
            serde_json::json!({"input": 420, "output": 15})
        );
        assert_eq!(
            token_counts(serde_json::json!({"prompt_tokens": 317, "completion_tokens": 28}))
                .unwrap(),
            serde_json::json!({"input": 317, "output": 28})
        );
        for bad in [
            serde_json::json!({"input_tokens": -2, "output_tokens": 3}),
            serde_json::json!({"input_tokens": 1.5, "output_tokens": 3}),
            serde_json::json!({"input_tokens": "16", "output_tokens": 3}),
            serde_json::json!({"input_tokens": 9007199254740991.0, "output_tokens": 3}),
        ] {
            assert_eq!(token_counts(bad).unwrap(), Value::Null);
        }
    }
}
