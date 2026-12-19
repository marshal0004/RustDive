//! The Rust port of `src/localdive/voice/commands.py`.
//!
//! Fidelity notes (see languages/python.md traps):
//! - `_plain` does `word.casefold().replace("ı", "i")` per the source (casefold first,
//!   THEN the dotted-i replace), then NFKD, drop combining marks U+0300..U+036F, then NFC.
//!   `casefold` = Unicode full case folding via the `caseless` crate: verified equal to
//!   Python's str.casefold on all code points by scripts/verify_caseless.rs.
//! - `_tokens` walks code points; `unicodedata.category(char)[0] in "LNM"` becomes
//!   `GeneralCategoryGroup::{Letter, Mark, Number}` from unicode-properties.
//! - `without_echo` ports CPython's difflib SequenceMatcher (isjunk=None, autojunk=False)
//!   exactly: find_longest_match + get_matching_blocks, including adjacent-block collapse.
//! - The phrase tables are copied verbatim from the original source, like the original.
//! - Python `str.strip()` trims Unicode whitespace; `char::is_whitespace` matches it.

#![forbid(unsafe_code)]

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use caseless::default_case_fold_str;
use unicode_normalization::UnicodeNormalization;
use unicode_properties::{GeneralCategoryGroup, UnicodeGeneralCategory};

// ---------------------------------------------------------------------------
// Phrase tables — verbatim from src/localdive/voice/commands.py.
// ---------------------------------------------------------------------------

const STOP_PHRASES: &[&str] = &[
    "stop|stop it|stop that|stop now|cancel|cancel that|abort|halt|wait|hold on|enough|never mind",
    "dur|durun|durdur|dursun|iptal|iptal et|bekle|yeter|kes|vazgeç|vazgeçtim|boş ver|boşver",
    "stopp|halt|halt an|anhalten|abbrechen|abbruch|brich ab|warte|warte mal|hör auf|aufhören|genug|vergiss es",
    "para|parar|pare|alto|detente|detén|detener|cancela|cancelar|espera|basta|déjalo|olvídalo",
    "arrête|arrêter|arrêtez|annule|annuler|annulez|attends|attendez|ça suffit|laisse tomber",
    "ferma|fermati|fermo|annulla|aspetta|basta|smetti|lascia stare|lascia perdere",
    "pare|parar|cancela|cancele|cancelar|espera|espere|chega|deixa pra lá|deixa para lá",
    "توقف|توقفي|قف|أوقف|وقف|إلغاء|ألغ|الغي|انتظر|كفى|خلاص",
    "रुको|रुकिए|रुक जाओ|रुकें|ठहरो|रद्द|रद्द करो|रद्द करें|बस|बस करो|बंद करो|स्टॉप|कैंसल",
    "থামো|থামুন|থাম|দাঁড়াও|বাতিল|বাতিল করো|বাতিল করুন|বন্ধ করো|অপেক্ষা করো|স্টপ",
    "止まって|止めて|とまって|とめて|やめて|待って|まって|ちょっと待って|ストップ|キャンセル|中止|停止",
    "멈춰|멈춰요|멈춰줘|멈춰 줘|그만|그만해|취소|취소해|취소해줘|잠깐|잠깐만|기다려|정지|중지|스톱",
    "停|停止|停下|停下来|取消|等等|等一下|暂停|算了|住手|别动",
    "simama|acha|sitisha|ghairi|subiri|ngoja|komesha|inatosha",
];
const CLEAR_PHRASES: &[&str] = &[
    "clear|clear it|clear all|clear the screen|clear the drawings|clear the screen drawings|remove the drawings|hide the drawings|erase the drawings",
    "temizle|ekranı temizle|çizimleri temizle|çizimleri sil|çizimleri kaldır|işaretleri kaldır",
    "leeren|aufräumen|zeichnungen löschen|lösche die zeichnungen|zeichnungen entfernen|entferne die zeichnungen|markierungen entfernen|markierungen löschen",
    "limpiar|limpia|limpia la pantalla|borra los dibujos|quita los dibujos|borra las marcas",
    "efface|effacer|efface l'écran|efface les dessins|enlève les dessins|supprime les dessins",
    "pulisci|pulisci lo schermo|cancella i disegni|togli i disegni|rimuovi i disegni",
    "limpar|limpe|limpa|limpar a tela|limpe a tela|apague os desenhos|remova os desenhos",
    "امسح|امسح الشاشة|امسح الرسومات|أزل الرسومات",
    "साफ़ करो|साफ करो|स्क्रीन साफ़ करो|स्क्रीन साफ करो|चित्र हटाओ|निशान हटाओ",
    "পরিষ্কার করো|স্ক্রিন পরিষ্কার করো|আঁকা মুছে ফেলো|দাগ মুছে ফেলো",
    "クリア|画面をクリア|画面をクリアして|描画を消して|図を消して|マークを消して",
    "클리어|화면 지워|화면 지워줘|화면 정리해|그림 지워|그림 지워줘|표시 지워|표시 지워줘",
    "清除|清屏|清除屏幕|清除标记|清除图形|清空标记",
    "safisha|safisha skrini|futa michoro|ondoa michoro",
];
const NEW_PHRASES: &[&str] = &[
    "start over|new conversation|start a new conversation|clear the conversation|reset the conversation|forget everything",
    "baştan başla|en baştan başla|sıfırdan başla|yeni konuşma|yeni sohbet|konuşmayı sıfırla|her şeyi unut",
    "von vorn|von vorne|fang von vorne an|neu anfangen|neues gespräch|neue unterhaltung|vergiss alles",
    "empezar de nuevo|empieza de nuevo|empecemos de nuevo|nueva conversación|olvida todo",
    "recommence|recommencer|recommençons|nouvelle conversation|oublie tout",
    "ricomincia|ricominciamo|ricomincia da capo|nuova conversazione|dimentica tutto",
    "começar de novo|comece de novo|recomeçar|nova conversa|esqueça tudo",
    "ابدأ من جديد|محادثة جديدة|انس كل شيء",
    "फिर से शुरू करो|नए सिरे से शुरू करो|नई बातचीत",
    "আবার শুরু করো|নতুন করে শুরু করো|নতুন কথোপকথন",
    "最初から|最初からやり直して|新しい会話",
    "처음부터|처음부터 다시|처음부터 다시 시작해|새 대화|새로운 대화",
    "重新开始|新对话|新的对话|开始新对话",
    "anza upya|mazungumzo mapya",
];
const YES_PHRASES: &[&str] = &[
    "yes|yeah|yep|sure|ok|okay|allow|allow it|confirm|go ahead|do it|yes do it",
    "evet|tamam|olur|peki|onayla|onaylıyorum|izin ver|yap|devam et",
    "ja|jawohl|klar|gerne|okay|erlauben|bestätigen|mach das|mach es|ja bitte",
    "sí|vale|claro|adelante|hazlo|permitir|de acuerdo",
    "oui|ouais|d'accord|vas-y|autoriser|bien sûr",
    "sì|va bene|certo|procedi|consenti|d'accordo",
    "sim|claro|pode|pode sim|permitir|isso",
    "نعم|أجل|حسنا|موافق|أيوه|اسمح",
    "हाँ|हां|जी|जी हाँ|जी हां|ठीक है|कर दो",
    "হ্যাঁ|হাঁ|জি|ঠিক আছে|করো",
    "はい|うん|ええ|いいよ|いいです|オーケー|お願いします|許可",
    "네|예|응|그래|좋아|허용|해줘",
    "是|是的|对|好|好的|可以|行|允许|确定",
    "ndiyo|sawa|haya|ruhusu",
];
const NO_PHRASES: &[&str] = &[
    "no|nope|no thanks|don't|do not|don't do it|deny|not now",
    "hayır|yok|olmaz|istemiyorum|yapma|izin verme|reddet|şimdi değil",
    "nein|nee|nein danke|lieber nicht|ablehnen|nicht jetzt",
    "no|mejor no|no gracias|denegar|ahora no",
    "non|non merci|refuser|pas maintenant",
    "no|no grazie|nega|non ora",
    "não|negar|agora não|não obrigado",
    "لا|كلا|ليس الآن|ارفض",
    "नहीं|ना|मत करो|अभी नहीं",
    "না|এখন না",
    "いいえ|いや|だめ|ダメ|いらない|拒否",
    "아니|아니요|아니오|안 돼|안돼|거부|싫어",
    "不|不要|不用|不行|不可以|不是|拒绝",
    "hapana|la|si sasa",
];
const NEXT_PHRASES: &[&str] = &[
    "then|and|and then|also|next|after that|afterwards",
    "sonra|ve|ayrıca|bir de|ardından|ondan sonra|daha sonra",
    "dann|und|und dann|danach|anschließend|außerdem|als nächstes",
    "luego|después|y|y luego|también|además",
    "ensuite|puis|et|et puis|aussi|après",
    "poi|e|e poi|anche|dopo|inoltre",
    "depois|e|e depois|também|em seguida",
    "ثم|وبعد ذلك|بعد ذلك|أيضا|بعدها",
    "फिर|और|और फिर|उसके बाद|इसके बाद",
    "তারপর|এরপর|এবং|আর",
    "それから|次に|そして|その後",
    "그리고|그다음|그 다음|그다음에|그 다음에|또|이어서",
    "然后|接着|还有|另外|之后",
    "kisha|halafu|na|pia|baadaye",
];
/// Said around the phrase without changing its meaning (POLITE in the source).
const POLITE: &str = "please|hey|localdive|local dive|lütfen|bitte|por favor|s'il te plaît|s'il vous plaît|per favore|من فضلك|कृपया|দয়া করে|ください|주세요|제발|请|tafadhali";
const BEFORE_STOP: &str = "no|ok|okay|oh|hayır|tamam|nein|non|não|لا|नहीं|না|いや|아니|不";

// ---------------------------------------------------------------------------
// Helpers, ports of the source's private functions.
// ---------------------------------------------------------------------------

/// Port of `_plain` (`commands.py:144`): lower case without Latin accents,
/// so that İ, I, é and e compare equal.
fn plain_word(word: &str) -> String {
    let folded = default_case_fold_str(word).replace('ı', "i");
    let nfkd: String = folded.chars().nfkd().collect();
    let stripped: String = nfkd
        .chars()
        .filter(|&c| !('\u{300}'..='\u{36F}').contains(&c))
        .collect();
    stripped.chars().nfc().collect()
}

/// Port of `_has_no_spaces` (`commands.py:139`): CJK ranges where a char stands alone.
fn has_no_spaces(c: char) -> bool {
    let code = c as u32;
    (0x3040..=0x30FF).contains(&code)
        || (0x3400..=0x9FFF).contains(&code)
        || (0xF900..=0xFAFF).contains(&code)
}

/// `unicodedata.category(char)[0] in "LNM"` (Letter, Number or Mark).
fn is_lnm(c: char) -> bool {
    matches!(
        c.general_category_group(),
        GeneralCategoryGroup::Letter | GeneralCategoryGroup::Mark | GeneralCategoryGroup::Number
    )
}

/// Port of `_tokens` (`commands.py:123`): (plain_word, start, end) per token.
fn tokens(text: &str) -> Vec<(String, usize, usize)> {
    let chars: Vec<char> = text.chars().collect();
    let mut out: Vec<(String, usize, usize)> = Vec::new();
    let mut word = String::new();
    let mut start = 0usize;
    for index in 0..=chars.len() {
        // The original appends " " so the loop runs one extra step to close the last word.
        let char = if index < chars.len() {
            chars[index]
        } else {
            ' '
        };
        let alone = has_no_spaces(char);
        if !word.is_empty() && (alone || !is_lnm(char)) {
            out.push((plain_word(&word), start, index));
            word.clear();
        }
        if alone {
            out.push((plain_word(&char.to_string()), index, index + 1));
        } else if is_lnm(char) {
            if word.is_empty() {
                start = index;
            }
            word.push(char);
        }
    }
    out
}

fn words_of(text: &str) -> Vec<String> {
    tokens(text).into_iter().map(|(w, _, _)| w).collect()
}

fn phrases_from(lines: &[&str]) -> HashSet<Vec<String>> {
    lines
        .iter()
        .flat_map(|line| line.split('|'))
        .map(words_of)
        .filter(|v| !v.is_empty())
        .collect()
}

struct Phrases {
    stop: HashSet<Vec<String>>,
    clear: HashSet<Vec<String>>,
    new_: HashSet<Vec<String>>,
    yes: HashSet<Vec<String>>,
    no: HashSet<Vec<String>>,
    next: HashSet<Vec<String>>,
    polite: HashSet<Vec<String>>,
    before_stop: HashSet<Vec<String>>,
    longest: usize,
}

fn phrases() -> &'static Phrases {
    static P: OnceLock<Phrases> = OnceLock::new();
    P.get_or_init(|| {
        let stop = phrases_from(STOP_PHRASES);
        let clear = phrases_from(CLEAR_PHRASES);
        let new_ = phrases_from(NEW_PHRASES);
        let yes = phrases_from(YES_PHRASES);
        let no = phrases_from(NO_PHRASES);
        let next = phrases_from(NEXT_PHRASES);
        let polite = phrases_from(&[POLITE]);
        let before_stop = phrases_from(&[BEFORE_STOP]);
        let longest = [&stop, &clear, &new_, &yes, &no, &next, &polite]
            .iter()
            .flat_map(|s| s.iter().map(|v| v.len()))
            .max()
            .unwrap_or(0);
        Phrases {
            stop,
            clear,
            new_,
            yes,
            no,
            next,
            polite,
            before_stop,
            longest,
        }
    })
}

/// Port of `_only` (`commands.py:169`): the words are phrases of one kind,
/// with nothing but fillers around them.
fn only(
    words: &[String],
    phrase_set: &HashSet<Vec<String>>,
    fillers: &HashSet<Vec<String>>,
) -> bool {
    let mut found = false;
    let mut rest = words;
    while !rest.is_empty() {
        let mut matched = false;
        for size in (1..=rest.len().min(phrases().longest)).rev() {
            if phrase_set.contains(&rest[..size]) {
                found = true;
                rest = &rest[size..];
                matched = true;
                break;
            }
            if fillers.contains(&rest[..size]) {
                rest = &rest[size..];
                matched = true;
                break;
            }
        }
        if !matched {
            return false;
        }
    }
    found
}

// ---------------------------------------------------------------------------
// Exported ports.
// ---------------------------------------------------------------------------

/// Port of `fixed_request` (`src/localdive/voice/commands.py:189`).
pub fn fixed_request(text: String) -> Result<Option<String>, String> {
    let p = phrases();
    let words = words_of(&text);
    let stop_fillers: HashSet<Vec<String>> = p.polite.union(&p.before_stop).cloned().collect();
    if only(&words, &p.stop, &stop_fillers) {
        return Ok(Some("stop".into()));
    }
    if only(&words, &p.clear, &p.polite) {
        return Ok(Some("clear".into()));
    }
    if only(&words, &p.new_, &p.polite) {
        return Ok(Some("new".into()));
    }
    Ok(None)
}

/// Port of `yes_or_no` (`src/localdive/voice/commands.py:202`).
pub fn yes_or_no(text: String) -> Result<Option<bool>, String> {
    let p = phrases();
    let words = words_of(&text);
    if only(&words, &p.no, &p.polite) {
        return Ok(Some(false));
    }
    if only(&words, &p.yes, &p.polite) {
        return Ok(Some(true));
    }
    Ok(None)
}

/// Port of `is_follow_up` (`src/localdive/voice/commands.py:210`).
pub fn is_follow_up(text: String) -> Result<bool, String> {
    let p = phrases();
    let words = words_of(&text);
    let bound = p.longest.min(words.len().saturating_sub(1));
    for size in 1..=bound {
        if p.next.contains(&words[..size]) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Port of `without_echo` (`src/localdive/voice/commands.py:216`).
pub fn without_echo(heard: String, spoken: String) -> Result<String, String> {
    const ECHO_SHARE: f64 = 0.6;
    let token_list = tokens(&heard);
    let words: Vec<String> = token_list.iter().map(|(w, _, _)| w.clone()).collect();
    let spoken_words = words_of(&spoken);
    let matcher = SequenceMatcher::new(&spoken_words, &words);
    let mut matched = 0usize;
    let mut end = 0usize;
    for (_, start, size) in matcher.get_matching_blocks() {
        matched += size;
        if size > 0 && matched as f64 >= ECHO_SHARE * ((start + size) as f64) {
            end = start + size;
        }
    }
    if end == token_list.len() {
        return Ok(String::new());
    }
    if end > 0 {
        let (_, start, _) = token_list[end];
        // Python slices by code point; Rust str slicing needs a byte index.
        let byte_start = char_to_byte(&heard, start);
        Ok(heard[byte_start..].trim().to_string())
    } else {
        Ok(heard.trim().to_string())
    }
}

/// Byte offset of the `index`-th code point in `s`.
fn char_to_byte(s: &str, index: usize) -> usize {
    s.char_indices()
        .nth(index)
        .map(|(b, _)| b)
        .unwrap_or(s.len())
}

// ---------------------------------------------------------------------------
// CPython difflib.SequenceMatcher (isjunk=None, autojunk=False).
// ---------------------------------------------------------------------------

struct SequenceMatcher<'a> {
    a: &'a [String],
    b: &'a [String],
    b2j: HashMap<&'a str, Vec<usize>>,
}

impl<'a> SequenceMatcher<'a> {
    fn new(a: &'a [String], b: &'a [String]) -> Self {
        let mut b2j: HashMap<&'a str, Vec<usize>> = HashMap::new();
        for (j, item) in b.iter().enumerate() {
            b2j.entry(item.as_str()).or_default().push(j);
        }
        SequenceMatcher { a, b, b2j }
    }

    /// CPython find_longest_match; junk branches dropped (isjunk=None: bjunk is empty).
    fn find_longest_match(
        &self,
        alo: usize,
        ahi: usize,
        blo: usize,
        bhi: usize,
    ) -> (usize, usize, usize) {
        let mut besti = alo;
        let mut bestj = blo;
        let mut bestsize = 0usize;
        let mut j2len: HashMap<usize, usize> = HashMap::new();
        for i in alo..ahi {
            let mut newj2len: HashMap<usize, usize> = HashMap::new();
            if let Some(jlist) = self.b2j.get(self.a[i].as_str()) {
                for &j in jlist {
                    if j < blo {
                        continue;
                    }
                    if j >= bhi {
                        break;
                    }
                    let k = if j > 0 {
                        j2len.get(&(j - 1)).copied().unwrap_or(0) + 1
                    } else {
                        1
                    };
                    newj2len.insert(j, k);
                    if k > bestsize {
                        besti = i + 1 - k;
                        bestj = j + 1 - k;
                        bestsize = k;
                    }
                }
            }
            j2len = newj2len;
        }
        // Extend by equal neighbors (all elements: bjunk is empty).
        while besti > alo && bestj > blo && self.a[besti - 1] == self.b[bestj - 1] {
            besti -= 1;
            bestj -= 1;
            bestsize += 1;
        }
        while besti + bestsize < ahi
            && bestj + bestsize < bhi
            && self.a[besti + bestsize] == self.b[bestj + bestsize]
        {
            bestsize += 1;
        }
        (besti, bestj, bestsize)
    }

    /// CPython get_matching_blocks: queue, sort, collapse adjacent, dummy tail.
    fn get_matching_blocks(&self) -> Vec<(usize, usize, usize)> {
        let la = self.a.len();
        let lb = self.b.len();
        let mut queue: Vec<(usize, usize, usize, usize)> = vec![(0, la, 0, lb)];
        let mut matching_blocks: Vec<(usize, usize, usize)> = Vec::new();
        while let Some((alo, ahi, blo, bhi)) = queue.pop() {
            let (i, j, k) = self.find_longest_match(alo, ahi, blo, bhi);
            if k > 0 {
                matching_blocks.push((i, j, k));
                if alo < i && blo < j {
                    queue.push((alo, i, blo, j));
                }
                if i + k < ahi && j + k < bhi {
                    queue.push((i + k, ahi, j + k, bhi));
                }
            }
        }
        matching_blocks.sort();
        let mut non_adjacent: Vec<(usize, usize, usize)> = Vec::new();
        let (mut i1, mut j1, mut k1) = (0, 0, 0);
        for &(i2, j2, k2) in &matching_blocks {
            if i1 + k1 == i2 && j1 + k1 == j2 {
                k1 += k2;
            } else {
                if k1 > 0 {
                    non_adjacent.push((i1, j1, k1));
                }
                i1 = i2;
                j1 = j2;
                k1 = k2;
            }
        }
        if k1 > 0 {
            non_adjacent.push((i1, j1, k1));
        }
        non_adjacent.push((la, lb, 0));
        non_adjacent
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stop_detection() {
        assert_eq!(fixed_request("stop".into()).unwrap(), Some("stop".into()));
        assert_eq!(
            fixed_request("please stop".into()).unwrap(),
            Some("stop".into())
        );
        assert_eq!(fixed_request("dur".into()).unwrap(), Some("stop".into()));
        assert_eq!(fixed_request("open firefox".into()).unwrap(), None);
        assert_eq!(yes_or_no("yes".into()).unwrap(), Some(true));
        assert_eq!(yes_or_no("no".into()).unwrap(), Some(false));
        assert_eq!(yes_or_no("hello there".into()).unwrap(), None);
        assert!(is_follow_up("then open the mail".into()).unwrap());
        assert!(!is_follow_up("open firefox".into()).unwrap());
    }

    #[test]
    fn echo_removal() {
        // Both verified against the original (see cases.jsonl, fn without_echo).
        assert_eq!(
            without_echo("open my mail".into(), "open your mail".into()).unwrap(),
            ""
        );
        // "stopping" vs "stop": the match is too small a share, nothing is echoed.
        assert_eq!(
            without_echo("stopping now the mail".into(), "stop now".into()).unwrap(),
            "stopping now the mail"
        );
    }
}
