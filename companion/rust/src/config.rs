//! Minimal config reader for wake-listener.config.json (no external crates,
//! keeping the companion a single small binary).

#[derive(Debug, Clone, PartialEq)]
pub enum Target {
    Desktop,
    Cli,
    Web,
}

/// Default local OpenCode web UI address (opencode pair / web flow on Windows).
pub const DEFAULT_WEB_URL: &str = "http://127.0.0.1:28894";

#[derive(Debug, Clone)]
pub struct Config {
    pub phrases: Vec<String>,
    pub target: Target,
    pub desktop_path: String,
    pub cli_command: String,
    pub web_url: String,
    pub confidence: f64,
    pub cooldown_seconds: u64,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            phrases: vec!["hey opencode".to_string()],
            target: Target::Desktop,
            desktop_path: String::new(),
            cli_command: "opencode".to_string(),
            web_url: DEFAULT_WEB_URL.to_string(),
            confidence: 0.6,
            cooldown_seconds: 10,
        }
    }
}

fn string_field(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{}\"", key);
    let at = json.find(&needle)? + needle.len();
    let rest = json[at..].trim_start().strip_prefix(':')?.trim_start();
    let rest = rest.strip_prefix('"')?;
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn string_array_field(json: &str, key: &str) -> Vec<String> {
    let needle = format!("\"{}\"", key);
    let Some(at) = json.find(&needle) else { return Vec::new() };
    let Some(open) = json[at..].find('[') else { return Vec::new() };
    let Some(close) = json[at + open..].find(']') else { return Vec::new() };
    let body = &json[at + open + 1..at + open + close];
    body.split('"')
        .enumerate()
        .filter(|(i, _)| i % 2 == 1)
        .map(|(_, s)| s.to_string())
        .collect()
}

fn number_field(json: &str, key: &str) -> Option<f64> {
    let needle = format!("\"{}\"", key);
    let at = json.find(&needle)? + needle.len();
    let rest = json[at..].trim_start().strip_prefix(':')?.trim_start();
    let token: String = rest
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    token.parse().ok()
}

pub fn parse_config(json: &str) -> Config {
    let mut config = Config::default();
    if let Some(phrase) = string_field(json, "phrase") {
        if !phrase.trim().is_empty() {
            config.phrases = vec![phrase];
        }
    }
    config.phrases.extend(string_array_field(json, "alsoPhrases"));
    if let Some(target) = string_field(json, "target") {
        config.target = if target.eq_ignore_ascii_case("cli") {
            Target::Cli
        } else if target.eq_ignore_ascii_case("web") {
            Target::Web
        } else {
            Target::Desktop
        };
    }
    if let Some(path) = string_field(json, "openCodeDesktopPath") {
        config.desktop_path = path;
    }
    if let Some(command) = string_field(json, "cliCommand") {
        if !command.trim().is_empty() {
            config.cli_command = command;
        }
    }
    if let Some(url) = string_field(json, "webURL") {
        if !url.trim().is_empty() {
            config.web_url = url;
        }
    }
    if let Some(confidence) = number_field(json, "confidence") {
        config.confidence = confidence.clamp(0.0, 1.0);
    }
    if let Some(cooldown) = number_field(json, "cooldownSeconds") {
        config.cooldown_seconds = cooldown as u64;
    }
    config
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_desktop_and_cli_targets() {
        let desktop = parse_config(r#"{"phrase":"hey opencode","target":"desktop"}"#);
        assert_eq!(desktop.target, Target::Desktop);
        let cli = parse_config(r#"{"target":"cli","cliCommand":"opencode --continue"}"#);
        assert_eq!(cli.target, Target::Cli);
        assert_eq!(cli.cli_command, "opencode --continue");
    }

    #[test]
    fn parses_web_target_and_url() {
        let web = parse_config(r#"{"target":"web"}"#);
        assert_eq!(web.target, Target::Web);
        assert_eq!(web.web_url, "http://127.0.0.1:28894");
        let custom = parse_config(r#"{"target":"WEB","webURL":"http://127.0.0.1:4096"}"#);
        assert_eq!(custom.target, Target::Web);
        assert_eq!(custom.web_url, "http://127.0.0.1:4096");
    }

    #[test]
    fn parses_phrases_and_numbers() {
        let config = parse_config(
            r#"{"phrase":"hey opencode","alsoPhrases":["này opencode"],"confidence":0.7,"cooldownSeconds":5}"#,
        );
        assert_eq!(config.phrases.len(), 2);
        assert_eq!(config.confidence, 0.7);
        assert_eq!(config.cooldown_seconds, 5);
    }

    #[test]
    fn defaults_are_sane() {
        let config = parse_config("{}");
        assert_eq!(config.phrases, vec!["hey opencode".to_string()]);
        assert_eq!(config.target, Target::Desktop);
    }
}
