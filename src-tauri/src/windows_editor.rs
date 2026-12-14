use std::env;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

pub(crate) fn launch(editor: &str, target: &Path) -> Result<(), String> {
    let (name, executable, install_dir) = match editor {
        "vscode" => ("Visual Studio Code", "Code.exe", Some("Microsoft VS Code")),
        "cursor" => ("Cursor", "Cursor.exe", Some("Cursor")),
        "zed" => ("Zed", "zed.exe", Some("Zed")),
        "idea" => ("IntelliJ IDEA", "idea64.exe", None),
        _ => {
            return Command::new("explorer.exe")
                .arg(target)
                .spawn()
                .map(|_| ())
                .map_err(|err| err.to_string());
        }
    };

    let path = env::var_os("PATH").unwrap_or_default();
    let programs = env::var_os("LOCALAPPDATA")
        .map(|dir| PathBuf::from(dir).join("Programs"))
        .into_iter()
        .chain(
            ["ProgramFiles", "ProgramFiles(x86)"]
                .into_iter()
                .filter_map(env::var_os)
                .map(PathBuf::from),
        );
    let installs = programs.filter_map(|dir| Some(dir.join(install_dir?)));
    let program = find_executable(executable, env::split_paths(&path), installs)
        .ok_or_else(|| format!("{name} ({executable}) was not found"))?;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    Command::new(program)
        .arg(target)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("{name}: {err}"))
}

fn find_executable(
    executable: &str,
    path: impl Iterator<Item = PathBuf>,
    installs: impl Iterator<Item = PathBuf>,
) -> Option<PathBuf> {
    path.filter(|dir| dir.is_absolute())
        .find_map(|dir| {
            let direct = dir.join(executable);
            if direct.is_file() {
                return Some(direct);
            }

            // VS Code and Cursor add their bin folder to PATH, while the exe sits above it.
            let bin = dir.file_name()?.to_str()?.eq_ignore_ascii_case("bin");
            let installed = dir.parent()?.join(executable);
            (bin && installed.is_file()).then_some(installed)
        })
        .or_else(|| {
            installs
                .filter(|dir| dir.is_absolute())
                .map(|dir| dir.join(executable))
                .find(|path| path.is_file())
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_editor_executable_from_a_bin_path_entry() {
        let temp = tempfile::tempdir().unwrap();
        let bin = temp.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        std::fs::write(bin.join("code.cmd"), "").unwrap();
        let executable = temp.path().join("Code.exe");
        std::fs::write(&executable, "").unwrap();

        assert_eq!(
            find_executable("Code.exe", [bin].into_iter(), std::iter::empty()),
            Some(executable)
        );
    }
}
