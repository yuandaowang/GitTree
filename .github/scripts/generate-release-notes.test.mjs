import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReleaseNotesMarkdown,
  classifyCommit,
  parseGitLogOutput,
} from './generate-release-notes.mjs';

describe('generate-release-notes', () => {
  it('classifies conventional commits including scopes and breaking markers', () => {
    assert.deepEqual(classifyCommit('feat(updater): add update check'), {
      bucket: 'features',
      cleaned: '**updater**: add update check',
    });
    assert.deepEqual(classifyCommit('fix!: drop legacy config'), {
      bucket: 'fixes',
      cleaned: '**Breaking:** drop legacy config',
    });
    assert.deepEqual(classifyCommit('ci(release): add SignPath workflow'), {
      bucket: 'chore',
      cleaned: '**release**: add SignPath workflow',
    });
    assert.deepEqual(classifyCommit('misc cleanup commit'), {
      bucket: 'other',
      cleaned: 'misc cleanup commit',
    });
  });

  it('builds grouped markdown notes and omits release bump commits when real changes exist', () => {
    const rawLog = [
      '43d481b000\t43d481b\tchore(release): bump version to 1.1.1',
      '6f619bb000\t6f619bb\tci(release): add SignPath Foundation code signing workflow and policies',
      '0b5dfec000\t0b5dfec\tfix(windows): suppress console window flash for background git and editor processes',
      '4d17ead000\t4d17ead\tfix(importer): support Windows bookmarks.xml and Linux SourceTree import',
      '15744b8000\t15744b8\tdocs(readme): rewrite landing page with visuals, badges, and SourceTree comparison',
    ].join('\n');

    const commits = parseGitLogOutput(rawLog);
    const md = buildReleaseNotesMarkdown({
      currentTag: 'v1.1.1',
      previousTag: 'v1.1.0',
      commits,
    });

    assert.match(md, /### Bug Fixes/);
    assert.match(md, /- \*\*windows\*\*: suppress console window flash.*`0b5dfec`/);
    assert.match(md, /### Documentation/);
    assert.match(md, /### Build, CI & Maintenance/);
    assert.doesNotMatch(md, /bump version to 1\.1\.1/);
    assert.match(
      md,
      /\*\*Full Changelog\*\*: https:\/\/github\.com\/yuandaowang\/GitTree\/compare\/v1\.1\.0\.\.\.v1\.1\.1/
    );
  });

  it('handles initial release with no previous tag', () => {
    const md = buildReleaseNotesMarkdown({
      currentTag: 'v1.0.0',
      previousTag: null,
      commits: [{ hash: 'abc', shortId: 'abc1234', subject: 'feat: initial release' }],
    });

    assert.match(md, /### Features/);
    assert.match(md, /- initial release \(`abc1234`\)/);
    assert.doesNotMatch(md, /Full Changelog/);
  });
});
