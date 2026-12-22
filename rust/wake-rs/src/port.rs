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

const GREETINGS: &str = "hey|hay|heya|ok|okay|oh|hi|yo|oi|हे|ओके|अरे|हाय|ये|ए";
const COMMANDS: &[&str] = &["wake up", "you there", "you awake", "are you there"];
const SPELLINGS: &[&str] = &["rc", "arcee", "arsea", "आरसी", "आर्सी", "अर्जी"];
const PAIRS: &[(&str, &str)] = &[("r", "c"), ("are", "see"), ("आर", "सी")];
const IRON_MAN: &[&str] = &[
    "jarvis",
    "jervis",
    "carvis",
    "friday",
    "जार्विस",
    "जारविस",
    "जर्विस",
    "जरविस",
    "फ्राइडे",
    "फ्रायडे",
];
/// The greeting fused into the name as one word ("ए" + "जर्विस" → "एजर्विस"):
/// the fusion carries the greeting, so it wakes RC on its own.
const FUSED: &[&str] = &["एजर्विस", "एफ्राइडे"];

fn greetings_set() -> &'static HashSet<&'static str> {
    static S: OnceLock<HashSet<&'static str>> = OnceLock::new();
    S.get_or_init(|| GREETINGS.split('|').collect())
}

/// Port of `_normalize` (`rc/wake.py`): lower-case words, edge punctuation stripped
/// (including the Devanagari danda), then only word characters remain.
fn normalize(text: &str) -> Vec<String> {
    text.to_lowercase()
        .replace('.', " ")
        .split_whitespace()
        .filter_map(|w| {
            let s = w.trim_matches(|c: char| c.is_ascii_punctuation() || c == '।' || c == '॥');
            if is_word(s) {
                Some(s.to_string())
            } else {
                None
            }
        })
        .collect()
}

/// Port of `_is_word` (`rc/wake.py`): letters, optionally with combining marks.
/// Devanagari writes vowels as marks (आरसी ends in ी); Rust's `is_alphabetic`
/// is the Unicode Alphabetic property, which already counts the vowel signs.
/// The nukta, the virama and the other marks it misses are listed by hand:
/// Python takes every mark from unicodedata, so this list is the one place
/// the two can drift — the recorded cases and the Hindi tests hold them equal.
fn is_word(s: &str) -> bool {
    !s.is_empty()
        && s.chars()
            .all(|c| c.is_alphabetic() || is_mark(c) || c == '\u{200c}' || c == '\u{200d}')
}

fn is_mark(c: char) -> bool {
    matches!(
        u32::from(c),
        0x0300..=0x036F   // combining diacritical marks (Latin, Greek, Cyrillic)
            | 0x093C | 0x094D | 0x0951..=0x0957 | 0x0962..=0x0963  // Devanagari nukta, virama, stress
            | 0x09BC | 0x09CD | 0x09E2..=0x09E3                    // Bengali
            | 0x0A3C | 0x0A4D | 0x0A70..=0x0A71                    // Gurmukhi
            | 0x0ABC | 0x0ACD | 0x0AE2..=0x0AE3                    // Gujarati
            | 0x0B3C | 0x0B4D | 0x0B62..=0x0B63                    // Oriya
            | 0x0BCD                                                // Tamil
            | 0x0C4D | 0x0C55..=0x0C56                              // Telugu
            | 0x0CBC | 0x0CCD | 0x0CE2..=0x0CE3                    // Kannada
            | 0x0D4D | 0x0DCA | 0x0D3B..=0x0D3C                    // Malayalam, Sinhala
            | 0x0E47..=0x0E4E                                      // Thai
            | 0x0EB8..=0x0EBC | 0x0EC8..=0x0ECD                    // Lao
    )
}

/// Port of `_is_name` (`rc/wake.py`): is `words[index]` (with its neighbor) the name?
/// greeted: the word follows a greeting, which the Iron Man names need.
fn is_name(word: &str, words: &[String], index: usize, greeted: bool) -> bool {
    if index + 1 < words.len() && PAIRS.contains(&(word, words[index + 1].as_str())) {
        return true;
    }
    if SPELLINGS.contains(&word) {
        return true;
    }
    if FUSED.contains(&word) {
        return true;
    }
    greeted && IRON_MAN.contains(&word)
}

/// Port of `_named_after` (`rc/wake.py:40`): greeting at `index` then the name
/// (one filler greeting allowed between).
fn named_after(words: &[String], index: usize) -> bool {
    if index + 1 >= words.len() {
        return false;
    }
    let rest = &words[index + 1..];
    if is_name(&rest[0], rest, 0, true) {
        return true;
    }
    rest.len() > 1 && greetings_set().contains(rest[0].as_str()) && is_name(&rest[1], rest, 1, true)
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
        if is_name(word, &words, index, false) {
            return Ok(serde_json::Value::String("awake".into()));
        }
        if greetings_set().contains(word.as_str()) && named_after(&words, index) {
            return Ok(serde_json::Value::String("awake".into()));
        }
    }
    Ok(serde_json::Value::String("asleep".into()))
}

/// Port of `_pair_len` (`rc/wake.py`): extra words past index the name
/// occupies — 1 for a two-word spelling ("R.C.", "r c"), else 0.
fn pair_len(words: &[String], index: usize) -> usize {
    if index + 1 < words.len() && PAIRS.contains(&(words[index].as_str(), words[index + 1].as_str())) {
        1
    } else {
        0
    }
}

/// Port of `request` (`rc/wake.py:68`).
pub fn request(text: String) -> Result<Option<String>, String> {
    let words = normalize(&text);
    for (index, word) in words.iter().enumerate() {
        if is_name(word, &words, index, false) {
            // The whole name is dropped, or its second word leaks into
            // every command ("c open the browser").
            return Ok(tail(&words, index + 1 + pair_len(&words, index)));
        }
        if greetings_set().contains(word.as_str()) && named_after(&words, index) {
            // The name starts at index+1 (directly) or index+2 (one filler between).
            if is_name(&words[index + 1], &words, index + 1, true) {
                return Ok(tail(&words, index + 2 + pair_len(&words, index + 1)));
            }
            return Ok(tail(&words, index + 3 + pair_len(&words, index + 2)));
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
        // A two-word spelling drops the whole name, or its second word leaks
        // into the request ("c open the browser") — what a translate-mode
        // transcript of "R.C." would produce.
        assert_eq!(
            request("R.C. open the browser".into()).unwrap(),
            Some("open the browser".into())
        );
        assert_eq!(
            request("r c open the mail".into()).unwrap(),
            Some("open the mail".into())
        );
        assert_eq!(
            request("are see open the mail".into()).unwrap(),
            Some("open the mail".into())
        );
        // Punctuation on the name ("rc," — how recognizers transcribe it) is
        // stripped from the edges, so the name still wakes RC.
        assert_eq!(wake_word("rc, open the mail".into()).unwrap(), "awake");
        assert_eq!(request("rc, wake up".into()).unwrap(), Some("".into()));
        // Without punctuation the wake command greets (empty request).
        assert_eq!(request("rc wake up".into()).unwrap(), Some("".into()));
        assert_eq!(request("open the mail".into()).unwrap(), None);
    }

    #[test]
    fn wake_detection_hindi() {
        // A recognizer set to Hindi spells the spoken name in Devanagari.
        assert_eq!(wake_word("आरसी ब्राउज़र खोलो".into()).unwrap(), "awake");
        assert_eq!(wake_word("आर सी मेरा कंप्यूटर बंद करो".into()).unwrap(), "awake");
        assert_eq!(wake_word("अर्जी एक गाना बजाओ".into()).unwrap(), "awake");
        assert_eq!(wake_word("अरे आरसी ब्राउज़र खोलो।".into()).unwrap(), "awake");
        assert_eq!(wake_word("ब्राउज़र खोलो".into()).unwrap(), "asleep");
        assert_eq!(
            request("आरसी ब्राउज़र खोलो".into()).unwrap(),
            Some("ब्राउज़र खोलो".into())
        );
    }

    #[test]
    fn wake_detection_iron_man() {
        // "hey jarvis" / "hey friday" wake RC; a bare weekday does not.
        assert_eq!(
            wake_word("hey jarvis open the mail".into()).unwrap(),
            "awake"
        );
        assert_eq!(
            wake_word("hey friday what time is it".into()).unwrap(),
            "awake"
        );
        assert_eq!(wake_word("हे जार्विस ब्राउज़र खोलो".into()).unwrap(), "awake");
        assert_eq!(wake_word("see you on friday".into()).unwrap(), "asleep");
        assert_eq!(
            request("hey jarvis open the mail".into()).unwrap(),
            Some("open the mail".into())
        );
        assert_eq!(
            request("हे जार्विस ब्राउज़र खोलो".into()).unwrap(),
            Some("ब्राउज़र खोलो".into())
        );
    }

    #[test]
    fn wake_detection_hard_j() {
        // "carvis" is what a recognizer wrote for a spoken "jarvis" whose J
        // sounded hard — recorded by the end-to-end test on real speech
        // ("hey, carvis opened a mail!").
        assert_eq!(
            wake_word("hey carvis open the mail".into()).unwrap(),
            "awake"
        );
        assert_eq!(wake_word("carvis".into()).unwrap(), "asleep");
        assert_eq!(
            request("hey carvis open the mail".into()).unwrap(),
            Some("open the mail".into())
        );
    }

    #[test]
    fn wake_detection_hindi_iron_man_as_decoded() {
        // The exact sentences a Hindi decoder produced for spoken "hey
        // jarvis": the schwa-deleted spelling (जर्विस), the greeting "ये", and
        // the greeting fused into the name (एजर्विस) — recorded from a real
        // rc voice --debug run.
        assert_eq!(wake_word("ये जर्विस".into()).unwrap(), "awake");
        assert_eq!(wake_word("एजर्विस".into()).unwrap(), "awake");
        assert_eq!(wake_word("ये जर्विस ब्राउज़र खोलो".into()).unwrap(), "awake");
        assert_eq!(
            request("ये जर्विस ब्राउज़र खोलो".into()).unwrap(),
            Some("ब्राउज़र खोलो".into())
        );
        // Unrelated Hindi stays asleep.
        assert_eq!(wake_word("ब्राउज़र खोलो".into()).unwrap(), "asleep");
    }
}
