//! The Rust port of `rc/wake.py`.
//!
//! Fidelity notes:
//! - `_normalize` lowercases, replaces "." with " ", splits on whitespace, keeps only
//!   `str.isalpha` words (Python isalpha: letters only by general category; Rust
//!   `char::is_alphabetic` is the Unicode Alphabetic property — close but not identical;
//!   the recorded cases + held-out inputs verify the domain we serve: recognizer output).
//! - The greeting set and name spellings are verbatim from the source.
//! - `Wake = Literal["awake", "asleep"]` crosses as a string; the recording holds it as
//!   a plain string, so `wake_word` returns serde_json::Value::String.

#![forbid(unsafe_code)]

use std::collections::HashSet;
use std::sync::OnceLock;

const GREETINGS: &str = "hey|hay|heya|ok|okay|oh|hi|yo|oi";
const COMMANDS: &[&str] = &["wake up", "you there", "you awake", "are you there"];

fn greetings_set() -> &'static HashSet<&'static str> {
    static S: OnceLock<HashSet<&'static str>> = OnceLock::new();
    S.get_or_init(|| GREETINGS.split('|').collect())
}

/// Port of `_normalize` (`rc/wake.py:24`): lower-case words, punctuation dropped.
fn normalize(text: &str) -> Vec<String> {
    text.to_lowercase()
        .replace('.', " ")
        .split_whitespace()
        .filter(|w| w.chars().all(|c| c.is_alphabetic()))
        .map(|w| w.to_string())
        .collect()
}

/// Port of `_is_name` (`rc/wake.py:34`): is `words[index]` (with its neighbor) the name?
fn is_name(word: &str, words: &[String], index: usize) -> bool {
    if word == "r" && index + 1 < words.len() && words[index + 1] == "c" {
        return true;
    }
    if word == "are" && index + 1 < words.len() && words[index + 1] == "see" {
        return true;
    }
    word == "rc" || word == "arcee" || word == "arsea"
}

/// Port of `_named_after` (`rc/wake.py:40`): greeting at `index` then the name
/// (one filler greeting allowed between).
fn named_after(words: &[String], index: usize) -> bool {
    if index + 1 >= words.len() {
        return false;
    }
    let rest = &words[index + 1..];
    if is_name(&rest[0], rest, 0) {
        return true;
    }
    rest.len() > 1 && greetings_set().contains(rest[0].as_str()) && is_name(&rest[1], rest, 1)
}

/// Port of `_tail` (`rc/wake.py:88`): the request after the name.
fn tail(words: &[String], start: usize) -> Option<String> {
    let rest = &words[start..];
    if rest.is_empty() {
        return Some(String::new());
    }
    let command = rest.join(" ");
    if COMMANDS.contains(&command.as_str()) {
        return Some(String::new());
    }
    Some(command)
}

/// Port of `wake_word` (`rc/wake.py:53`).
pub fn wake_word(text: String) -> Result<serde_json::Value, String> {
    let words = normalize(&text);
    for (index, word) in words.iter().enumerate() {
        if is_name(word, &words, index) {
            return Ok(serde_json::Value::String("awake".into()));
        }
        if greetings_set().contains(word.as_str()) && named_after(&words, index) {
            return Ok(serde_json::Value::String("awake".into()));
        }
    }
    Ok(serde_json::Value::String("asleep".into()))
}

/// Port of `request` (`rc/wake.py:68`).
pub fn request(text: String) -> Result<Option<String>, String> {
    let words = normalize(&text);
    for (index, word) in words.iter().enumerate() {
        if is_name(word, &words, index) {
            return Ok(tail(&words, index + 1));
        }
        if greetings_set().contains(word.as_str()) && named_after(&words, index) {
            // The name starts at index+1 (directly) or index+2 (one filler between).
            if is_name(&words[index + 1], &words, index + 1) {
                return Ok(tail(&words, index + 2));
            }
            return Ok(tail(&words, index + 3));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wake_detection() {
        assert_eq!(wake_word("rc open the mail".into()).unwrap(), "awake");
        assert_eq!(wake_word("hey rc what time is it".into()).unwrap(), "awake");
        assert_eq!(wake_word("open the mail please".into()).unwrap(), "asleep");
        assert_eq!(
            request("rc open the mail".into()).unwrap(),
            Some("open the mail".into())
        );
        // Matches the original: "rc," (with the comma) is dropped by normalize,
        // so this sentence does not address RC at all (a quirk we keep, cases verify it).
        assert_eq!(request("rc, wake up".into()).unwrap(), None);
        // Without punctuation the wake command greets (empty request).
        assert_eq!(request("rc wake up".into()).unwrap(), Some("".into()));
        assert_eq!(request("open the mail".into()).unwrap(), None);
    }
}
