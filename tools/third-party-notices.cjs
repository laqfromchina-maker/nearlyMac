// Generate or verify THIRD_PARTY_NOTICES.txt after fetching the locked Windows
// dependencies. Requires Node.js 18+ and Cargo on PATH. No network access.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const target = 'x86_64-pc-windows-msvc';
const output = path.join(root, 'THIRD_PARTY_NOTICES.txt');
const clean = s => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
const compact = s => s.replace(/\s+/g, ' ').trim();
const read = file => clean(fs.readFileSync(file, 'utf8'));
const cargo = (...args) => execFileSync('cargo', [...args, '--frozen'], {
  cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024
});

function dependencies() {
  // Cargo tree applies the feature resolver and platform filters. Metadata
  // supplies the license expression and the path of that exact package.
  const tree = cargo('tree', '--target', target, '--edges', 'normal,no-proc-macro',
    '--prefix', 'none', '--format', '{p}', '--color', 'never');
  const metadata = JSON.parse(cargo('metadata', '--format-version', '1', '--filter-platform', target));
  const names = new Set(tree.trim().split(/\r?\n/).slice(1).map(s => s.replace(/ \(\*\)$/, '')));
  const pkgs = metadata.packages.filter(p => names.has(p.name + ' v' + p.version));
  assert(names.size && pkgs.length === names.size, 'Cargo dependency graph mismatch');
  return pkgs.map(p => {
    assert(p.source?.startsWith('registry+') && p.license, 'Review source and license for ' + p.name);
    const dir = path.dirname(p.manifest_path);
    return { name: p.name, id: p.name + ' ' + p.version, license: p.license, dir,
      text: file => read(path.join(dir, file)), credits: new Set(), refs: new Set() };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// The two Rust bindings omit their repository-level MIT file. The MSVC
// binding links a separate Microsoft SDK library. Keep these texts pinned
// to the actual upstream revision and the x64 static library, respectively.
const revision = 'edc2caf886175ccaebe86078c9cfe1ae2a187328';
const sdk = 'Microsoft.Web.WebView2 1.0.3800.47';
const loaderHash = '89c6b872783b8f6c3cedbff618adb42082d455c615453ae10cfc753f1e8f25d8';
const sdkUrl = 'https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47';
const bindingsUrl = 'https://github.com/wravery/webview2-rs/blob/' + revision + '/LICENSE';
const bindingsLicense = `MIT License

Copyright (c) 2021 Bill Avery

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const sdkLicense = `Copyright (C) Microsoft Corporation. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * The name of Microsoft Corporation, or the names of its contributors
may not be used to endorse or promote products derived from this
software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const sdkNotice = `NOTICES AND INFORMATION
Do Not Translate or Localize

This software incorporates material from third parties. Microsoft makes certain
open source code available at https://3rdpartysource.microsoft.com, or you may
send a check or money order for US $5.00, including the product name, the open
source component name, and version number, to:

Source Code Compliance Team
Microsoft Corporation
One Microsoft Way
Redmond, WA 98052
USA

Notwithstanding any other terms, you may reverse engineer this software to the
extent required to debug changes to any libraries licensed under the GNU Lesser
General Public License.

----------------------------------------------------------------

Antlr3.Runtime 3.5.2-rc1 - BSD 3-Clause

[The "BSD license"]
Copyright (c) 2011 The ANTLR Project
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

 1. Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.
 2. Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in the
    documentation and/or other materials provided with the distribution.
 3. Neither the name of the copyright holder nor the names of its
    contributors may be used to endorse or promote products derived from
    this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE AUTHOR \`\`AS IS'' AND ANY EXPRESS OR
IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES
OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY DIRECT, INDIRECT,
INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT
NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

---------------------------------------------------------

---------------------------------------------------------

StringTemplate4 4.0.9-rc1 - BSD 3-Clause

[The "BSD license"]
Copyright (c) 2011 The ANTLR Project
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

 1. Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.
 2. Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in the
    documentation and/or other materials provided with the distribution.
 3. Neither the name of the copyright holder nor the names of its
    contributors may be used to endorse or promote products derived from
    this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE AUTHOR \`\`AS IS'' AND ANY EXPRESS OR
IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES
OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY DIRECT, INDIRECT,
INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT
NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

---------------------------------------------------------`;

// Keep notices embedded in source files. Cargo's license field describes
// the whole crate and does not list every attribution in individual files.
function sourceNotices(pkg, add) {
  function comments(file, pattern) {
    const found = pkg.text(file).match(pattern);
    assert(found, 'Recheck the notice in ' + pkg.id + '/' + file);
    add(pkg, file, found[0].replace(/^[ \t]*\/\/ ?/gm, ''));
  }
  switch (pkg.name) {
    case 'tao':
      comments('src/keyboard.rs', /^\/\/ This file contains a substantial portion[\s\S]+?^\/\/ -+ END OF W3C SHORT NOTICE .+$/m);
      break;
    case 'icu_provider':
      comments('src/marker.rs', /\/\/ This code is adapted from https:\/\/github\.com\/rust-lang\/rustc-hash,[\s\S]*?except according to those terms\./);
      break;
    case 'serde_json':
      comments('src/lexical/mod.rs', /^\/\/ The code in this module[\s\S]*?copyright Alexander Huszagh\./);
      break;
    case 'webview2-com':
    case 'webview2-com-sys':
      assert.equal(JSON.parse(pkg.text('.cargo_vcs_info.json')).git.sha1, revision,
        'Recheck webview2-rs/LICENSE against the new commit');
      add(pkg, 'webview2-rs/LICENSE', bindingsLicense);
      if (pkg.name === 'webview2-com-sys') {
        const lib = fs.readFileSync(path.join(pkg.dir, 'x64', 'WebView2LoaderStatic.lib'));
        assert.equal(createHash('sha256').update(lib).digest('hex'), loaderHash,
          'Recheck the Microsoft.Web.WebView2 package license and notice');
        add(pkg, sdk + '/LICENSE.txt', sdkLicense);
        add(pkg, sdk + '/NOTICE.txt', sdkNotice);
      }
      break;
  }

  // Collect distinct Rust source credits, including ISC files in aws-lc-rs
  // and rustls-webpki. Skip the generated Windows API bindings.
  function visit(dir) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, f.name);
      if (f.isDirectory()) visit(file);
      if (!f.isFile() || !f.name.endsWith('.rs')) continue;
      const lines = fs.readFileSync(file, 'utf8').matchAll(
        /^[ \t]*\/\/[!\/ ]*([Cc]opyright (?:\(c\) |© )?(?:\d{4}|Amazon|Mozilla|The rust-url).+)$/gm);
      for (const [, line] of lines) {
        if (!line.includes('W3C') && !line.includes('World Wide Web Consortium')
          && !(pkg.name === 'dpi' && line.startsWith('Copyright ©'))) {
          pkg.credits.add(line.replace(/\. See the COPYRIGHT$/, '.').trim());
        }
      }
    }
  }
  const src = path.join(pkg.dir, 'src');
  if (!pkg.name.startsWith('windows') && fs.existsSync(src)) visit(src);
}

function generate(pkgs) {
  const sections = new Map();
  const mitStart = 'Permission is hereby granted, free of charge';
  const mit = bindingsLicense.slice(bindingsLicense.indexOf(mitStart));
  const apache = pkgs.find(p => p.name === 'encoding_rs').text('LICENSE-APACHE');
  const apacheTerms = s => compact(s.split('END OF TERMS AND CONDITIONS')[0]);
  const apacheAppendix = s => compact(s.split('END OF TERMS AND CONDITIONS')[1] || '')
    .replace('brackets "{}"', 'brackets "[]"')
    .replace(/Copyright .+? Licensed under the Apache License/, 'Licensed under the Apache License');

  function add(pkg, file, raw) {
    let text = clean(raw);
    assert(text && !text.includes('\uFFFD'), 'Check encoding of ' + pkg.id + '/' + file);
    // Consolidate only matching standard clauses. Keep the upstream holders
    // beside each package, including custom notices in the Apache appendix.
    const start = text.indexOf(mitStart);
    if (start >= 0 && compact(text.slice(start)) === compact(mit)) {
      const prefix = text.slice(0, start).replace(/^(The )?MIT License( \(MIT\))?\s*/, '').trim();
      const credits = prefix.split('\n').filter(Boolean);
      if (credits.every(line => /^Copyright /.test(line))) {
        credits.forEach(line => pkg.credits.add(line));
        text = 'MIT License\n\n' + mit;
      }
    } else if (text.startsWith('Apache License') && text.includes('END OF TERMS AND CONDITIONS')
      && apacheTerms(text) === apacheTerms(apache)
      && (!apacheAppendix(text) || apacheAppendix(text) === apacheAppendix(apache))) {
      for (const [, line] of text.matchAll(/^[ \t]*(Copyright [^\n]+)/gm)) {
        if (!line.includes('yyyy')) pkg.credits.add(line);
      }
      text = apache;
    }
    const key = compact(text);
    if (!sections.has(key)) {
      sections.set(key, { index: '[' + String(sections.size + 1).padStart(2, '0') + ']',
        text, files: new Set(), users: new Set() });
    }
    const section = sections.get(key);
    section.files.add(file);
    section.users.add(pkg.id);
    pkg.refs.add(section.index);
  }

  for (const pkg of pkgs) {
    const names = fs.readdirSync(pkg.dir, { withFileTypes: true })
      .filter(f => f.isFile() && /^(?:unlicen[cs]e|licen[cs]e|notice|copyright|copying|third[-_]party|patents)(?:[-_.]|$)/i.test(f.name))
      .map(f => f.name).sort();
    if (pkg.name === 'aws-lc-sys') names.push('aws-lc/LICENSE', 'aws-lc/third_party/fiat/LICENSE');
    for (const file of names) add(pkg, file, pkg.text(file));
    sourceNotices(pkg, add);
    assert(pkg.refs.size, 'Missing license text for ' + pkg.id);
  }

  const lines = [
    'nearlyMac · 第三方许可及声明',
    '================================',
    '',
    'Windows x64 发布版（' + target + '）',
    '',
    '下表列出 Cargo.lock 锁定的 ' + pkgs.length + ' 个常规依赖版本，包含直接和间接依赖。',
    '范围按目标平台的 Cargo 依赖树确定，排除开发依赖、构建工具和过程宏。',
    '每个条目保留上游的许可表达式。方括号中的编号指向下方的许可和通知。',
    '相同条款合并展示，版权署名列在对应条目下或保留在原文中。',
    '部分上游文件同时收录多个许可，本文保留其完整内容。',
    '',
    'Rust 软件包来源可按名称和版本在 https://crates.io/ 查询。',
    'WebView2 的 Rust 绑定采用上游仓库根目录中的 MIT 许可。',
    bindingsUrl,
    '通过绑定静态链接的 WebView2LoaderStatic.lib 来自 ' + sdk + '。',
    sdkUrl,
    'SDK 的许可与通知单独收录。WebView2 运行时及安装包中的其他独立组件',
    '适用各自条款，来源与随附声明位置见安装版使用说明。',
    '',
    '在源码目录运行 node tools/third-party-notices.cjs 可重新生成本文件。',
    '添加 --check 选项可仅核对内容。',
    '',
    '一、依赖、上游许可与署名',
    '------------------------',
    ''
  ];
  for (const pkg of pkgs) {
    lines.push(pkg.id + '  |  ' + pkg.license + '  |  ' + [...pkg.refs].sort().join(' '));
    const credits = new Map();
    for (const line of [...pkg.credits].sort()) {
      const key = line.replace(/^Copyright \(c\) /, 'Copyright ').replace(/\.$/, '');
      if (!credits.has(key)) credits.set(key, line);
    }
    for (const line of credits.values()) lines.push('    ' + line);
  }
  lines.push('', '二、许可与通知原文', '------------------');
  for (const section of sections.values()) {
    const users = [...section.users];
    const label = users.length <= 3 ? users.join(' / ') : users.length + ' 个依赖共用，详见上表';
    lines.push('', '='.repeat(74), section.index + ' ' + label,
      '上游文件  ' + [...section.files].join(' / '), '');
    lines.push(section.text);
  }
  const result = lines.join('\n') + '\n';
  assert(!/[a-z]:[\\/](?!\/)|\/(?:Users|home)\/|file:\/\/|\.cargo[\\/]registry/i.test(result),
    'Unexpected local path in public notices');
  return result;
}

const result = generate(dependencies());
if (process.argv[2] === '--check') {
  if (read(output) !== result.trim()) throw new Error('THIRD_PARTY_NOTICES.txt is out of date');
  console.log('Verified THIRD_PARTY_NOTICES.txt');
} else {
  assert(process.argv.length === 2, 'Usage: node tools/third-party-notices.cjs [--check]');
  fs.writeFileSync(output, result);
  console.log('Generated THIRD_PARTY_NOTICES.txt');
}
