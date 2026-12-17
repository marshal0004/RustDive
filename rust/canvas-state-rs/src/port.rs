//! The Rust port of `src/canvas-state.mjs`: the offline canvas-goal grammar. The models
//! take conditions, other actions and quoted titles; this parses reset, favorite and
//! keep-title-and-palette requests in English and Mandarin.

#![forbid(unsafe_code)]

use crate::js;
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

// JS `/i` without `u` folds ASCII case only, which Rust's `(?i)` does too.
macro_rules! re {
    ($name:ident, $pat:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pat).unwrap());
    };
}
re!(PLEASE, r"(?i)^(?:please\s+|请\s*)");
re!(TAIL, r"[.!。！]$");
re!(
    RESET,
    r"(?i)^(?:reset (?:this|the) poster(?: to (?:its |the )?defaults?(?: state)?)?(?: using the reset button)?|(?:还原|重置|恢复)(?:这张|此)?海报(?:到默认状态)?)$"
);
re!(
    FAV_ON,
    r"(?i)^(?:mark (?:this|the) poster as (?:a )?favou?rite|add (?:this|the) poster to (?:my )?favou?rites|(?:favou?rite|star) (?:this|the) poster|收藏(?:(?:这张|此)?海报)?)$"
);
re!(
    FAV_OFF,
    r"(?i)^(?:remove (?:this|the) poster from (?:my )?favou?rites|(?:unfavou?rite|unstar) (?:this|the) poster|取消收藏(?:(?:这张|此)?海报)?|取消(?:这张|此)?海报的收藏)$"
);
re!(
    KEEP,
    r"(?i)[.。,，]\s*(?:keep (?:the )?(?:current )?(?:title and (?:the )?palette|palette and (?:the )?title)|保留(?:当前)?(?:标题和配色|配色和标题))$"
);

fn is_safe_integer(n: f64) -> bool {
    n.fract() == 0.0 && n.abs() <= 2f64.powi(53) - 1.0
}

fn nullish(v: &Value) -> Option<&'static str> {
    if v.is_null() {
        Some("null")
    } else {
        js::is_undefined(v).then_some("undefined")
    }
}

/// `o.k` read; `nullish` names the TypeError wording.
fn prop(o: &Value, k: &str) -> Result<Value, String> {
    nullish(o).map_or(Ok(o.get(k).cloned().unwrap_or_else(js::undefined)), |w| {
        Err(format!(
            "TypeError: Cannot read properties of {w} (reading '{k}')"
        ))
    })
}

/// Destructuring `const { k } = o` of null/undefined.
fn destructure(o: &Value, k: &str) -> Result<Value, String> {
    match nullish(o) {
        Some(w) => Err(format!(
            "TypeError: Cannot destructure property '{k}' of 'object {w}' as it is {w}."
        )),
        None => Ok(o.get(k).cloned().unwrap_or_else(js::undefined)),
    }
}

fn strict_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(_), Value::Number(_)) => {
            matches!((js::as_number(a), js::as_number(b)), (Some(x), Some(y)) if x == y)
        }
        _ => (js::is_undefined(a) && js::is_undefined(b)) || a == b,
    }
}

fn default_poster() -> Value {
    // recorded-literal: the original's own frozen defaultPoster (src/canvas-state.mjs:1)
    serde_json::json!({"selected": "sea", "currentTitle": "Above it all", "favorite": false, "hasAnnotations": false})
}

/// Port of `canvasGoal` (`src/canvas-state.mjs:21`).
pub fn canvas_goal(request: Value, initial: Value) -> Result<Value, String> {
    let Some(units) = js::string_units(&request) else {
        return Err(match nullish(&request) {
            Some(w) => format!("TypeError: Cannot read properties of {w} (reading 'trim')"),
            None => "TypeError: request.trim is not a function".into(),
        });
    };
    let text = String::from_utf16(&units)
        .map_err(|_| "TypeError: request.trim is not a function".to_string())?;
    let text = TAIL
        .replace(PLEASE.replace(text.trim(), "").trim(), "")
        .trim()
        .to_string();
    if RESET.is_match(&text)
        && let Some(rv) =
            js::as_number(&prop(&initial, "resetVersion")?).filter(|n| is_safe_integer(*n))
    {
        return Ok(serde_json::json!({"expected": default_poster(), "resetAfter": js::number(rv)}));
    }
    let preserve = KEEP.is_match(&text);
    let intent = if preserve {
        KEEP.replace(&text, "").trim().to_string()
    } else {
        text
    };
    let favorite = match (FAV_ON.is_match(&intent), FAV_OFF.is_match(&intent)) {
        (true, _) => Some(true),
        (_, true) => Some(false),
        _ => return Ok(Value::Null),
    };
    if !preserve {
        return Ok(serde_json::json!({"expected": {"favorite": favorite}}));
    }
    let selected = destructure(&initial, "selected")?;
    let current_title = prop(&initial, "currentTitle")?;
    // recorded-literal: the original's own paletteNames keys (src/canvas-state.mjs:8)
    if !matches!(selected.as_str(), Some("sea" | "dusk" | "forest")) || !current_title.is_string() {
        return Ok(Value::Null);
    }
    Ok(
        serde_json::json!({"expected": {"favorite": favorite, "selected": selected, "currentTitle": current_title}}),
    )
}

/// Port of `canvasGoalMet` (`src/canvas-state.mjs:40`).
pub fn canvas_goal_met(arg0: Value, current: Value) -> Result<Value, String> {
    let expected = destructure(&arg0, "expected")?;
    let reset_after = prop(&arg0, "resetAfter")?;
    if expected.is_null()
        || js::is_undefined(&expected)
        || current.is_null()
        || js::is_undefined(&current)
    {
        return Err("TypeError: Cannot convert undefined or null to object".into());
    }
    let ra = if reset_after.is_null() {
        Some(0.0)
    } else {
        js::as_number(&reset_after)
    };
    let reset_ok = js::is_undefined(&reset_after)
        || matches!((js::as_number(&prop(&current, "resetVersion")?), ra), (Some(n), Some(a)) if is_safe_integer(n) && n > a);
    let entries_pass = match &expected {
        Value::Object(map) => map
            .iter()
            .all(|(k, v)| matches!(prop(&current, k), Ok(cv) if strict_eq(&cv, v))),
        Value::Array(items) => items
            .iter()
            .enumerate()
            .all(|(i, v)| matches!(prop(&current, &i.to_string()), Ok(cv) if strict_eq(&cv, v))),
        _ => true, // a boxed primitive has no entries
    };
    Ok(Value::Bool(reset_ok && entries_pass))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_reset_favorite_and_preserves() {
        let initial =
            serde_json::json!({"selected": "forest", "currentTitle": "Solstice", "favorite": true});
        let reset = canvas_goal("Reset the poster to its default state using the Reset button.".into(),
            serde_json::json!({"selected": "sea", "currentTitle": "Above it all", "favorite": false, "resetVersion": 2})).unwrap();
        assert_eq!(
            reset,
            serde_json::json!({"expected": default_poster(), "resetAfter": 2})
        );
        let fav = canvas_goal("请收藏这张海报。".into(), initial.clone()).unwrap();
        assert_eq!(fav, serde_json::json!({"expected": {"favorite": true}}));
        let keep = canvas_goal(
            "Remove this poster from favorites. Keep the current title and palette.".into(),
            initial,
        )
        .unwrap();
        assert_eq!(
            keep,
            serde_json::json!({"expected": {"favorite": false, "selected": "forest", "currentTitle": "Solstice"}})
        );
        let none = canvas_goal(
            "Make the poster butter yellow".into(),
            serde_json::json!({"selected": "sea"}),
        )
        .unwrap();
        assert_eq!(none, Value::Null);
    }

    #[test]
    fn goal_met_compares_only_expected_fields() {
        let goal = serde_json::json!({"expected": {"favorite": false, "selected": "forest", "currentTitle": "Solstice"}});
        let poster =
            serde_json::json!({"selected": "forest", "currentTitle": "Solstice", "favorite": true});
        assert_eq!(canvas_goal_met(goal, poster).unwrap(), Value::Bool(false));
        let reset_goal = serde_json::json!({"expected": {"selected": "sea"}, "resetAfter": 2});
        assert_eq!(
            canvas_goal_met(
                reset_goal.clone(),
                serde_json::json!({"selected": "sea", "resetVersion": 1})
            )
            .unwrap(),
            Value::Bool(false)
        );
        assert_eq!(
            canvas_goal_met(
                reset_goal,
                serde_json::json!({"selected": "sea", "resetVersion": 5})
            )
            .unwrap(),
            Value::Bool(true)
        );
        assert!(canvas_goal_met(Value::Null, Value::Null).is_err());
    }
}
