# Privacy Policy

**GitTree** is a local-first desktop Git client built with Tauri v2, Rust, and React.

## Data Collection

- **No Telemetry or Analytics**: GitTree does not collect, track, or transmit usage analytics, crash reports, telemetry, or personal user data to any developer-controlled or third-party servers.
- **Local Storage Only**: Repository lists, workspace settings, labels, and preferences are stored locally on your machine using your operating system's application data directory.
- **Network Requests**: Network communication occurs **only** when you explicitly trigger Git remote operations (`clone`, `fetch`, `pull`, `push`, remote branch/tag actions) or enable optional background auto-fetch against your configured Git remotes, using your local Git credentials, SSH agent, and `.gitconfig`.

## Security

- Untrusted newly discovered repositories block automatic local hook execution and external tool launches until explicitly trusted by the user.
- Exported diagnostics automatically redact detected credentials, tokens, and local home/clone directory paths.

## Contact

For privacy or security questions, please open an issue at [github.com/yuandaowang/GitTree/issues](https://github.com/yuandaowang/GitTree/issues).
