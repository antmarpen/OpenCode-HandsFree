//! Wake-phrase matching: case, punctuation and common diacritics are ignored,
//! mirroring gui/lib/wake-word.js so both halves behave the same.

pub fn normalize_words(text: &str) -> Vec<String> {
    let mut out = String::new();
    for ch in text.chars() {
        let lower: String = ch.to_lowercase().collect();
        for c in lower.chars() {
            let mapped = match c {
                'à' | 'á' | 'ả' | 'ã' | 'ạ' | 'ă' | 'ằ' | 'ắ' | 'ẳ' | 'ẵ' | 'ặ' | 'â' | 'ầ'
                | 'ấ' | 'ẩ' | 'ẫ' | 'ậ' => 'a',
                'è' | 'é' | 'ẻ' | 'ẽ' | 'ẹ' | 'ê' | 'ề' | 'ế' | 'ể' | 'ễ' | 'ệ' => 'e',
                'ì' | 'í' | 'ỉ' | 'ĩ' | 'ị' => 'i',
                'ò' | 'ó' | 'ỏ' | 'õ' | 'ọ' | 'ô' | 'ồ' | 'ố' | 'ổ' | 'ỗ' | 'ộ' | 'ơ' | 'ờ'
                | 'ớ' | 'ở' | 'ỡ' | 'ợ' => 'o',
                'ù' | 'ú' | 'ủ' | 'ũ' | 'ụ' | 'ư' | 'ừ' | 'ứ' | 'ử' | 'ữ' | 'ự' => 'u',
                'ỳ' | 'ý' | 'ỷ' | 'ỹ' | 'ỵ' => 'y',
                'đ' => 'd',
                'ñ' => 'n',
                'ç' => 'c',
                c if c.is_ascii_alphanumeric() => c,
                _ => ' ',
            };
            out.push(mapped);
        }
    }
    out.split_whitespace().map(|w| w.to_string()).collect()
}

/// True when `text` contains the wake `phrase` as consecutive words.
pub fn matches_phrase(text: &str, phrase: &str) -> bool {
    let words = normalize_words(text);
    let wanted = normalize_words(phrase);
    if wanted.is_empty() || words.len() < wanted.len() {
        return false;
    }
    words.windows(wanted.len()).any(|window| window == wanted.as_slice())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_ignoring_case_and_punctuation() {
        assert!(matches_phrase("Hey, OpenCode!", "hey opencode"));
        assert!(matches_phrase("hey opencode open the project", "hey opencode"));
        assert!(!matches_phrase("open the project", "hey opencode"));
    }

    #[test]
    fn matches_vietnamese_diacritics() {
        assert!(matches_phrase("Này OpenCode", "nay opencode"));
        assert!(matches_phrase("nay opencode", "này opencode"));
    }

    #[test]
    fn empty_phrase_never_matches() {
        assert!(!matches_phrase("hey opencode", ""));
        assert!(!matches_phrase("", "hey opencode"));
    }
}
