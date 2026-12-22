//! Discovery reads metadata only. Execution is separate and restricted to known adapters.
use super::*;
use std::{
    fs,
    io::Read,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
};

const TOOLS: &[(&str, &str, &str)] = &[
    ("DSH", "dsh", ".dsh/settings.yaml"),
    ("Hermes", "hermes", ".hermes/config.yaml"),
    ("Codex", "codex", ".codex/config.toml"),
    ("Claude Code", "claude", ".claude/settings.json"),
    ("opencode", "opencode", ""),
    ("codearts", "codearts", ""),
    ("deveco", "deveco", ""),
    ("openclaw", "openclaw", ""),
    ("pi", "pi", ""),
    ("cursor-agent", "cursor-agent", ""),
    ("copilot", "copilot", ""),
    ("kimi", "kimi", ""),
    ("reasonix", "reasonix", ""),
    ("kiro-cli", "kiro-cli", ""),
    ("codebuddy", "codebuddy", ""),
    ("agy", "agy", ""),
    ("qodercli", "qodercli", ""),
    ("qoderclicn", "qoderclicn", ""),
    ("traecli", "traecli", ""),
    ("grok", "grok", ""),
    ("qwen", "qwen", ""),
    ("qwenpaw", "qwenpaw", ""),
    ("mcode", "mcode", ""),
    ("dim", "dim", ""),
    ("zeroclaw", "zeroclaw", ""),
    ("omp", "omp", ""),
];

// Only accept literal model IDs. Ignore interpolation, URLs and complex YAML/TOML.
fn safe_model(s: &str) -> Option<String> {
    let s = s.trim().trim_matches(['"', '\'']);
    (!s.is_empty()
        && s.len() <= 128
        && !s.starts_with("sk-")
        && !s.contains("//")
        && s.bytes()
            .all(|x| x.is_ascii_alphanumeric() || b"._-/:@+".contains(&x)))
    .then(|| s.to_owned())
}

fn model(tool: &str, raw: &str) -> Option<String> {
    if tool == "claude" {
        let settings: Value = serde_json::from_str(raw).ok()?;
        return safe_model(
            settings["model"]
                .as_str()
                .or_else(|| settings["env"]["ANTHROPIC_MODEL"].as_str())?,
        );
    }
    let (section, key) = match tool {
        "dsh" => ("agent-default-model:", "model"),
        "hermes" => ("model:", "default"),
        "codex" => ("", "model"),
        _ => return None,
    };
    let mut inside = false;
    for line in raw.lines() {
        let line = line.split('#').next()?.trim_end();
        if line.is_empty() {
            continue;
        }
        if tool == "codex" {
            if line.trim_start().starts_with('[') {
                break;
            }
            if let Some((k, v)) = line.split_once('=')
                && k.trim() == key
            {
                return safe_model(v);
            }
        } else if !line.starts_with(' ') {
            inside = line == section;
        } else if inside
            && let Some((k, v)) = line.split_once(':')
            && k.trim() == key
        {
            return safe_model(v);
        }
    }
    None
}

fn model_options(home: &Path, tool: &str, default_model: &Option<String>) -> (Vec<String>, Value) {
    let mut models = Vec::new();
    if let Some(id) = default_model {
        models.push(id.clone());
    }
    let mut efforts = json!({});
    if tool == "codex"
        && let Ok(f) = fs::File::open(home.join(".codex/models_cache.json"))
        && let Ok(cache) = serde_json::from_reader::<_, Value>(f.take(4194304))
        && let Some(list) = cache["models"].as_array()
    {
        for entry in list.iter().take(128) {
            if entry["visibility"] == "hide" {
                continue;
            }
            if let Some(id) = entry["slug"].as_str().and_then(safe_model) {
                if !models.contains(&id) {
                    models.push(id.clone());
                }
                efforts[&id] = json!(
                    entry["supported_reasoning_levels"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|level| level["effort"].as_str().and_then(safe_model))
                        .collect::<Vec<_>>()
                );
            }
        }
    }
    (models, efforts)
}

fn inventory(
    home: &Path,
    dirs: &[PathBuf],
    processes: &[String],
    overrides: &std::collections::HashMap<String, PathBuf>,
) -> Vec<Value> {
    let hooks = home.join(".multica/hooks");
    let hooks = hooks.canonicalize().unwrap_or(hooks);
    let dirs: Vec<_> = dirs
        .iter()
        .filter(|d| d.is_absolute() && d.canonicalize().is_ok_and(|c| c != hooks))
        .collect();
    TOOLS
        .iter()
        .filter_map(|&(name, tool, config)| {
            let file = home.join(config);
            let configured = !config.is_empty() && file.is_file();
            let binary = overrides
                .get(tool)
                .cloned()
                .into_iter()
                .chain(dirs.iter().map(|d| d.join(tool)))
                .find(|p| {
                    p.is_absolute()
                        && p.metadata()
                            .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
                });
            let path = binary.as_ref().map(|p| {
                p.strip_prefix(home)
                    .map(|rel| format!("~/{}", rel.display()))
                    .unwrap_or_else(|_| p.display().to_string())
            });
            let running = processes.iter().any(|p| p == tool);
            if !configured && binary.is_none() && !running {
                return None;
            }
            let default_model = if configured {
                let mut raw = String::new();
                fs::File::open(file)
                    .ok()
                    .and_then(|f| f.take(1048576).read_to_string(&mut raw).ok())
                    .and_then(|_| model(tool, &raw))
            } else {
                None
            };
            let (models,efforts)=model_options(home,tool,&default_model);
            let fingerprint=binary.as_ref().and_then(|b|{
                let m=b.metadata().ok()?;
                Some(hash(format!("{:?}:{:?}:{}",b.canonicalize().ok()?,m.modified().ok()?,m.len()).as_bytes()))
            });
            Some(json!({"name":name,"command":tool,"path":path,"running":running,"fingerprint":fingerprint,
            "evaluation":fingerprint.is_some() && tool=="codex",
            "config":configured.then(||format!("~/{config}")),"model":default_model,"models":models,"efforts":efforts}))
        })
        .collect()
}

fn scan_inner(include_processes: bool) -> Result<Vec<Value>> {
    let home = PathBuf::from(env::var_os("HOME").context("服务未设置 HOME")?);
    let mut dirs = env::split_paths(&env::var_os("PATH").unwrap_or_default()).collect::<Vec<_>>();
    dirs.extend(env::split_paths(
        &env::var_os("LAB_LOGIN_PATH").unwrap_or_default(),
    ));
    let mut overrides = std::collections::HashMap::new();
    for &(_, tool, _) in TOOLS {
        let key = tool.replace('-', "_").to_ascii_uppercase();
        if let Some(p) = env::var_os(format!("LAB_{key}_PATH"))
            .or_else(|| env::var_os(format!("MULTICA_{key}_PATH")))
        {
            overrides.insert(tool.to_string(), PathBuf::from(p));
        }
    }
    dirs.extend(
        [
            ".local/bin",
            ".local/share/pnpm",
            ".volta/bin",
            ".bun/bin",
            ".cargo/bin",
            ".claude/local/node_modules/.bin",
            ".npm-global/bin",
            ".hermes/hermes-agent/venv/bin",
            ".claude/local/bin",
        ]
        .map(|d| home.join(d)),
    );
    let mut processes = Vec::new();
    #[cfg(target_os = "linux")]
    if include_processes {
        use std::os::unix::fs::MetadataExt;
        let uid = fs::metadata("/proc/self")?.uid();
        for entry in fs::read_dir("/proc")?.flatten() {
            if entry.file_name().to_string_lossy().parse::<u32>().is_err() {
                continue;
            }
            if entry.metadata().is_ok_and(|m| m.uid() == uid)
                && let Ok(comm) = fs::read_to_string(entry.path().join("comm"))
            {
                processes.push(comm.trim().to_owned());
            }
        }
    }
    Ok(inventory(&home, &dirs, &processes, &overrides))
}

pub async fn discover() -> Reply {
    let items = tokio::task::spawn_blocking(|| scan_inner(true)).await??;
    Ok(Json(json!({"items":items})))
}

pub async fn resolve(cfg: &Value) -> Result<Value> {
    let command = text(cfg, "runtime")?;
    let rt = tokio::task::spawn_blocking(|| scan_inner(false))
        .await??
        .into_iter()
        .find(|r| r["command"] == command && r["fingerprint"].is_string())
        .context("未找到可执行的运行时，请重新发现")?;
    let model = cfg.get("model").unwrap_or(&Value::Null);
    ensure!(
        model.is_null() || model == "" || rt["models"].as_array().unwrap().contains(model),
        "运行时未提供该模型"
    );
    if let Some(e) = cfg.get("effort") {
        ensure!(
            e == ""
                || rt["efforts"][model.as_str().unwrap_or("")]
                    .as_array()
                    .is_some_and(|a| a.contains(e)),
            "模型不支持该推理强度"
        );
    }
    Ok(rt)
}
pub async fn executable(cfg: &Value) -> Result<PathBuf> {
    let rt = resolve(cfg).await?;
    ensure!(
        rt["evaluation"] == true,
        "该运行时暂未接入自动评测，请选择 Codex"
    );
    ensure!(
        rt["fingerprint"] == cfg["fingerprint"],
        "运行时已变更，请重新保存 Agent 版本"
    );
    let p = text(&rt, "path")?;
    Ok(if let Some(rel) = p.strip_prefix("~/") {
        PathBuf::from(env::var_os("HOME").context("缺少 HOME")?).join(rel)
    } else {
        PathBuf::from(p)
    })
}
pub async fn answer(cfg: &Value, prompt: String) -> Result<Value> {
    use std::process::Stdio;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut cmd = tokio::process::Command::new(executable(cfg).await?);
    let dir = tempfile::tempdir()?;
    cmd.current_dir(dir.path()).env_clear();
    for key in [
        "PATH",
        "HOME",
        "LANG",
        "HTTPS_PROXY",
        "HTTP_PROXY",
        "NO_PROXY",
        "OPENAI_API_KEY",
    ] {
        if let Some(value) = env::var_os(key) {
            cmd.env(key, value);
        }
    }
    cmd.args([
        "exec",
        "--json",
        "--ephemeral",
        "--skip-git-repo-check",
        "--ignore-user-config",
        "--sandbox",
        "read-only",
        "--disable",
        "shell_tool",
    ]);
    if let Some(model) = cfg["model"].as_str().filter(|x| !x.is_empty()) {
        cmd.args(["-m", model]);
    }
    if let Some(e) = cfg["effort"].as_str().filter(|x| !x.is_empty()) {
        cmd.arg("-c").arg(format!("model_reasoning_effort=\"{e}\""));
    }
    let mut child = cmd
        .arg("-")
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = child.stdout.take().unwrap().take(4194304);
    let mut out = Vec::new();
    tokio::time::timeout(std::time::Duration::from_secs(120), async {
        tokio::try_join!(
            async {
                stdin.write_all(prompt.as_bytes()).await?;
                drop(stdin);
                Ok(())
            },
            stdout.read_to_end(&mut out)
        )?;
        ensure!(out.len() < 4194304, "运行时输出超限");
        ensure!(
            child.wait().await?.success(),
            "Codex 调用失败，请检查 CLI 版本与登录状态"
        );
        Ok::<(), anyhow::Error>(())
    })
    .await
    .context("运行时响应超时")??;
    let mut answer = None;
    let mut usage = Value::Null;
    for line in out.split(|b| *b == b'\n') {
        let Ok(frame) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        match frame["type"].as_str() {
            Some("item.completed") if frame["item"]["type"] == "agent_message" => {
                answer = Some(text_output(&frame["item"])?)
            }
            Some("turn.completed") => usage = frame["usage"].clone(),
            _ => {}
        }
    }
    let tokens = usage["input_tokens"]
        .as_u64()
        .zip(usage["output_tokens"].as_u64())
        .and_then(|(a, b)| a.checked_add(b));
    Ok(
        json!({"answer":answer.context("运行时未返回回答")?,"tokens":tokens,"input_tokens":usage["input_tokens"],"output_tokens":usage["output_tokens"],"turns":1}),
    )
}
fn text_output(item: &Value) -> Result<String> {
    Ok(item["text"]
        .as_str()
        .context("运行时回答格式错误")?
        .trim()
        .to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn discovers_only_matching_tools() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let dirs = [home.to_owned()];
        assert!(inventory(home, &dirs, &[], &Default::default()).is_empty());
        fs::create_dir(home.join(".claude")).unwrap();
        fs::write(
            home.join(".claude/settings.json"),
            r#"{"model":"haiku","env":{"ANTHROPIC_API_KEY":"secret"}}"#,
        )
        .unwrap();
        fs::write(home.join("codex"), "").unwrap();
        fs::set_permissions(home.join("codex"), fs::Permissions::from_mode(0o700)).unwrap();
        let rows = inventory(
            home,
            &dirs,
            &["dsh".into(), "hermesctl".into()],
            &Default::default(),
        );
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0]["running"], true);
        assert_eq!(rows[1]["path"], "~/codex");
        assert_eq!(rows[2]["model"], "haiku");
        assert!(!json!(rows).to_string().contains("secret"));
    }
    #[test]
    fn ignores_hooks_and_broken_links() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let hook = home.join(".multica/hooks");
        fs::create_dir_all(&hook).unwrap();
        std::os::unix::fs::symlink("/bin/sh", hook.join("claude")).unwrap();
        std::os::unix::fs::symlink(home.join("missing"), home.join("codex")).unwrap();
        let dirs = [hook, home.to_owned()];
        assert!(inventory(home, &dirs, &[], &Default::default()).is_empty());
        let custom =
            std::collections::HashMap::from([("hermes".to_string(), PathBuf::from("/bin/sh"))]);
        assert_eq!(inventory(home, &dirs, &[], &custom)[0]["path"], "/bin/sh");
    }

    #[test]
    fn lists_only_visible_codex_models_and_efforts() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join(".codex");
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("models_cache.json"),json!({"models":[
            {"slug":"main","supported_reasoning_levels":[{"effort":"medium"},{"effort":"${SECRET}"}]},
            {"slug":"other"},{"slug":"hidden","visibility":"hide"},{"slug":"sk-secret"}
        ]}).to_string()).unwrap();
        let (models, efforts) = model_options(home.path(), "codex", &Some("main".into()));
        assert_eq!(models, ["main", "other"]);
        assert_eq!(efforts["main"], json!(["medium"]));
        assert!(model_options(home.path(), "claude", &None).0.is_empty());
    }

    #[test]
    fn reads_default_model_only() {
        assert_eq!(
            model(
                "dsh",
                "other:\n  model: other\nagent-default-model:\n  model: 'org/test'"
            )
            .as_deref(),
            Some("org/test")
        );
        assert_eq!(
            model("hermes", "model:\n  default: my-model\n").as_deref(),
            Some("my-model")
        );
        assert_eq!(
            model("codex", "model = \"test\" # default").as_deref(),
            Some("test")
        );
        assert_eq!(model("codex", "[profiles.alt]\nmodel = \"alt\""), None);
        assert_eq!(model("claude", r#"{"model":"${SECRET}"}"#), None);
    }
}
