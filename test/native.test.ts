import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAndroid } from '../src/model/android.ts';
import { readExpo } from '../src/model/expo.ts';
import { iosDeviceFamilies, readIos } from '../src/model/ios.ts';
import { buildModel, emptyConfig, readPackageJson } from '../src/model/model.ts';
import { BinaryPlist, readPlist } from '../src/model/plist.ts';
import { renderJson } from '../src/report/json.ts';
import { renderMarkdown } from '../src/report/markdown.ts';
import { renderSarif } from '../src/report/sarif.ts';
import { scan } from '../src/scan.ts';
import { fixture, tempDir } from './helpers.ts';

test('app target plist is found, extension and tests ignored', () => {
  const { info, notChecked } = readIos(fixture('_ios-targets'));
  assert.ok(info);
  assert.equal(info.appPlist, 'App/Info.plist');
  assert.deepEqual(info.candidates, []);
  assert.deepEqual(notChecked, []);
  assert.ok(info.plist);
  assert.deepEqual(info.plist.getKey(['UISupportedInterfaceOrientations']), {
    value: ['UIInterfaceOrientationPortrait'],
    line: 13,
  });
  // The widget extension's own portrait-only list is not the app's.
  assert.equal(info.plist.getKey(['NSExtension']), undefined);
  assert.deepEqual(info.nativeFiles, ['ios/App/AppDelegate.mm', 'ios/Widget/Widget.swift']);
});

test('a tvOS target is left out', () => {
  const { info, notChecked } = readIos(fixture('_ios-two-platforms'));
  assert.ok(info);
  assert.equal(info.appPlist, 'App/Info.plist');
  assert.equal(info.target, 'App');
  assert.equal(info.project, 'App.xcodeproj/project.pbxproj');
  assert.ok(info.plist);
  assert.equal(notChecked.some((n) => n.what === 'ios'), false);
  assert.deepEqual(info.setting('SDKROOT'), { values: ['iphoneos'], resolved: true });
});

test('two iPhone app targets stay undecided', () => {
  const { info, notChecked } = readIos(fixture('_ios-two-apps'));
  assert.ok(info);
  assert.equal(info.appPlist, null);
  assert.deepEqual(info.candidates, ['App/Info.plist', 'AppLite/Info.plist']);
  assert.equal(info.target, null);
  assert.equal(info.setting('TARGETED_DEVICE_FAMILY'), null);
  assert.ok(notChecked.some((n) => n.what === 'ios'));
});

test('a setting only at project level is inherited', () => {
  const { info } = readIos(fixture('_ios-project-level-settings'));
  assert.ok(info);
  assert.equal(info.target, 'App');
  assert.deepEqual(info.setting('IPHONEOS_DEPLOYMENT_TARGET'), { values: ['13.4'], resolved: true });
  assert.deepEqual(iosDeviceFamilies(info), ['iphone', 'ipad']);
});

test('the target level wins; a variable is unresolved', () => {
  const { info } = readIos(fixture('_ios-target-level-settings'));
  assert.ok(info);
  assert.deepEqual(info.setting('IPHONEOS_DEPLOYMENT_TARGET'), { values: ['15.1'], resolved: true });
  assert.deepEqual(info.setting('EXAMPLE_MIN_VERSION'), { values: ['$(MIN_IOS)'], resolved: false });
  assert.equal(info.setting('NOT_SET'), null);
  assert.deepEqual(iosDeviceFamilies(info), ['iphone']);
});

test('plist values and lines', () => {
  const plist = readPlist(readFileSync(fixture('_ios-targets', 'ios/App/Info.plist'), 'utf8'));
  assert.deepEqual(plist.getKey(['CFBundleDisplayName']), { value: 'Example & Demo', line: 5 });
  assert.deepEqual(plist.getKey(['CFBundleVersion'])?.value, '$(CURRENT_PROJECT_VERSION)');
  assert.deepEqual(plist.getKey(['UIRequiresFullScreen']), { value: false, line: 11 });
  assert.deepEqual(plist.getKey(['UISupportedInterfaceOrientations', '0']), {
    value: 'UIInterfaceOrientationPortrait',
    line: 15,
  });
  assert.equal((plist.getKey(['UISupportedInterfaceOrientations~ipad'])?.value as string[]).length, 4);
  assert.deepEqual(plist.getKey(['NSAppTransportSecurity', 'NSAllowsArbitraryLoads']), { value: false, line: 26 });
  assert.deepEqual(plist.getKey(['UIAppFonts'])?.value, []);
  assert.equal(plist.getKey(['MinimumOSVersion'])?.value, 16);
  assert.equal(plist.getKey(['ExampleScale'])?.value, 1.5);
  assert.equal(plist.getKey(['Missing']), undefined);
  assert.equal(plist.getKey(['UISupportedInterfaceOrientations', '7']), undefined);
  assert.equal(typeof plist.value, 'object');
  assert.throws(() => readPlist('bplist00\u0000\u0001'), BinaryPlist);
});

test('binary plist → not checked', () => {
  const { info, notChecked } = readIos(fixture('_ios-binary-plist'));
  assert.equal(info?.appPlist, 'App/Info.plist');
  assert.equal(info?.plist, null);
  assert.equal(notChecked.length, 1);

  const report = scan({ root: fixture('_ios-binary-plist'), now: new Date(0) });
  const item = report.notChecked.find((n) => n.what === 'ios/App/Info.plist');
  assert.ok(item, JSON.stringify(report.notChecked));
  assert.match(item.reason, /binary plist/);
});

test('no project file: plists are candidates, none is chosen', () => {
  const root = tempDir();
  mkdirSync(join(root, 'ios', 'App'), { recursive: true });
  writeFileSync(join(root, 'ios', 'App', 'Info.plist'), readFileSync(fixture('_ios-targets', 'ios/App/Info.plist')));
  const { info, notChecked } = readIos(root);
  assert.equal(info?.appPlist, null);
  assert.deepEqual(info?.candidates, ['App/Info.plist']);
  assert.match(notChecked[0]?.reason ?? '', /app target/);
});

test('manifest attrs with lines; opt-out read', () => {
  const { info } = readAndroid(fixture('_android', 'literal'));
  assert.ok(info);
  assert.equal(info.manifest, 'android/app/src/main/AndroidManifest.xml');
  const launcher = info.activities.find((a) => a.launcher);
  assert.ok(launcher);
  assert.equal(launcher.name, '.MainActivity');
  assert.deepEqual(launcher.attrs['android:screenOrientation'], { value: 'portrait', line: 18 });
  assert.equal(launcher.optOut, false);
  assert.equal(info.application.optOut, true);
  assert.deepEqual(info.application.attrs['android:resizeableActivity'], { value: 'false', line: 9 });
  const settings = info.activities.find((a) => a.name === '.SettingsActivity');
  assert.equal(settings?.launcher, false);
  assert.equal(settings?.attrs['android:maxAspectRatio']?.value, '2.1');
  assert.equal(info.activities.length, 2);
});

test('targetSdk literal 36; via root ext 35; variable → unresolved', () => {
  const literal = readAndroid(fixture('_android', 'literal')).info?.targetSdk;
  assert.deepEqual(literal, {
    value: 36,
    resolved: true,
    evidence: { file: 'android/app/build.gradle', line: 11, setting: 'targetSdkVersion', value: '36' },
  });

  const viaExt = readAndroid(fixture('_android', 'root-ext')).info?.targetSdk;
  assert.deepEqual(viaExt, {
    value: 35,
    resolved: true,
    evidence: { file: 'android/build.gradle', line: 6, setting: 'ext.targetSdkVersion', value: '35' },
  });

  const variable = readAndroid(fixture('_android', 'variable')).info;
  assert.equal(variable?.manifest, null);
  assert.deepEqual(variable?.targetSdk, {
    value: null,
    resolved: false,
    evidence: { file: 'android/app/build.gradle.kts', line: 10, setting: 'targetSdk', value: 'chosenTarget' },
  });
});

test('expo static values; expo dynamic flagged with plugins', () => {
  const root = fixture('_expo-static');
  const stat = readExpo(root, readPackageJson(root)).info;
  assert.ok(stat);
  assert.equal(stat.file, 'app.json');
  assert.equal(stat.dynamic, false);
  assert.deepEqual(stat.values.orientation, { value: 'portrait', file: 'app.json', line: 5, setting: 'expo.orientation' });
  assert.deepEqual(stat.values.requireFullScreen, {
    value: true,
    file: 'app.json',
    line: 8,
    setting: 'expo.ios.requireFullScreen',
  });
  assert.equal(stat.values.androidScreenOrientation, undefined);
  assert.deepEqual(stat.plugins, ['expo-router', 'expo-build-properties']);

  const dynRoot = fixture('_expo-dynamic');
  const dyn = readExpo(dynRoot, readPackageJson(dynRoot)).info;
  assert.ok(dyn);
  assert.equal(dyn.file, 'app.config.js');
  assert.equal(dyn.dynamic, true);
  assert.deepEqual(dyn.values, {});
  assert.deepEqual(dyn.plugins, ['expo-screen-orientation', 'expo-font']);

  const fnRoot = fixture('_expo-config-function');
  const fn = readExpo(fnRoot, readPackageJson(fnRoot)).info;
  assert.ok(fn);
  assert.equal(fn.file, 'app.config.ts');
  assert.equal(fn.dynamic, false);
  assert.deepEqual(fn.values.orientation, { value: 'landscape', file: 'app.config.ts', line: 7, setting: 'orientation' });
  assert.deepEqual(fn.values.androidScreenOrientation?.line, 9);
  assert.deepEqual(fn.plugins, ['expo-localization']);

  assert.equal(scan({ root, now: new Date(0) }).app.kind, 'expo');
  assert.deepEqual(scan({ root, now: new Date(0) }).app.platforms, ['ios', 'android']);
});

function expo(name: string) {
  const root = fixture(name);
  return readExpo(root, readPackageJson(root));
}

test('a literal orientation is read when plugins are built in code', () => {
  const { info, notChecked } = expo('_expo-partly-dynamic');
  assert.ok(info);
  assert.equal(info.dynamic, false);
  assert.deepEqual(info.values.orientation, {
    value: 'portrait',
    file: 'app.config.js',
    line: 11,
    setting: 'expo.orientation',
  });
  assert.equal(info.values.newArchEnabled?.value, false);
  assert.equal(info.values.newArchEnabled?.line, 12);
  assert.ok(info.plugins.includes('expo-camera'), JSON.stringify(info.plugins));
  assert.deepEqual(info.unresolved, []);
  assert.deepEqual(notChecked, []);
});

test('a spread after the key makes it unresolved', () => {
  const { info, notChecked } = expo('_expo-spread-after');
  assert.ok(info);
  assert.equal(info.dynamic, false);
  assert.equal(info.values.orientation, undefined);
  assert.equal(info.unresolved[0]?.key, 'orientation');
  assert.equal(info.unresolved[0]?.expr, "'portrait' (a spread follows)");
  assert.equal(info.unresolved[0]?.line, 6);
  assert.deepEqual(notChecked, [
    { what: 'app.config.js', reason: 'part of the Expo config comes from a spread: overrides' },
  ]);
});

test('a key set from a variable is unresolved with its expression', () => {
  const { info } = expo('_expo-key-from-code');
  assert.ok(info);
  assert.equal(info.dynamic, false);
  assert.equal(info.values.orientation, undefined);
  assert.deepEqual(info.unresolved, [{ key: 'orientation', expr: 'ORIENTATION', line: 6 }]);
});

test('a spread without the key gives one note and no value', () => {
  const { info, notChecked } = expo('_expo-spread-only');
  assert.ok(info);
  assert.equal(info.dynamic, false);
  assert.deepEqual(info.values, {});
  assert.deepEqual(info.unresolved, []);
  assert.deepEqual(notChecked, [{ what: 'app.config.js', reason: 'part of the Expo config comes from a spread: base' }]);
  const report = scan({ root: fixture('_expo-spread-only'), now: new Date(0) });
  assert.equal(report.notChecked.filter((n) => n.what === 'app.config.js').length, 1);
});

test('bare app with app.json is not Expo', () => {
  const root = fixture('_bare-with-app-json');
  const model = buildModel({ root }, emptyConfig());
  assert.equal(model.kind, 'bare');
  assert.equal(model.expo, null);
  assert.equal(scan({ root, now: new Date(0) }).app.kind, 'bare');
});

test('expo config with native folders is expo-with-native', () => {
  const root = tempDir();
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ dependencies: { expo: '55.0.0', 'react-native': '0.88.1' } }),
  );
  writeFileSync(join(root, 'app.json'), '{ "expo": { "name": "Example" } }\n');
  mkdirSync(join(root, 'ios'));
  const model = buildModel({ root }, emptyConfig());
  assert.equal(model.kind, 'expo-with-native');
  assert.deepEqual(model.platforms, ['ios']);
  assert.equal(model.expo?.file, 'app.json');
  assert.equal(model.android, null);
});

test('gradle.properties: values with lines; comments left out; the later line wins', () => {
  const { info } = readAndroid(fixture('_android-properties'));
  assert.ok(info);
  assert.deepEqual(info.gradleProperties, {
    file: 'android/gradle.properties',
    values: {
      'org.gradle.jvmargs': { value: '-Xmx2048m', line: 2 },
      newArchEnabled: { value: 'false', line: 7 },
      hermesEnabled: { value: 'true', line: 6 },
    },
  });
  // No gradle.properties: null.
  assert.equal(readAndroid(fixture('_android', 'literal')).info?.gradleProperties, null);
});

test('resource items are read from every values folder with file and line', () => {
  const { info } = readAndroid(fixture('_android-resources'));
  assert.ok(info);
  assert.deepEqual(info.resourceItems, [
    {
      file: 'android/app/src/main/res/values/styles.xml',
      line: 4,
      name: 'android:editTextBackground',
      value: '@drawable/rn_edit_text_material',
    },
    {
      file: 'android/app/src/main/res/values/styles.xml',
      line: 5,
      name: 'android:windowOptOutEdgeToEdgeEnforcement',
      value: 'true',
    },
    {
      file: 'android/app/src/main/res/values-v35/styles.xml',
      line: 4,
      name: 'android:windowOptOutEdgeToEdgeEnforcement',
      value: 'false',
    },
  ]);
  assert.deepEqual(readAndroid(fixture('_android', 'literal')).info?.resourceItems, []);
});

test('the Podfile is read without its comments', () => {
  const { info } = readIos(fixture('_ios-podfile'));
  assert.ok(info?.podfile);
  assert.equal(info.podfile.file, 'ios/Podfile');
  const lines = info.podfile.lines;
  assert.equal(lines.length, 11);
  assert.equal(lines[0], '');
  assert.equal(
    lines[1],
    `require Pod::Executable.execute_command('node', ['-p', 'require.resolve("react-native/scripts/react_native_pods.rb")']).strip`,
  );
  assert.equal(lines[3], '');
  assert.equal(lines[4], "platform :ios, '13.4'");
  // A # inside a string is not a comment.
  assert.equal(lines[9], '  puts "#{config}"');
  assert.equal(readIos(fixture('_ios-targets')).info?.podfile, null);
});

test('an Expo app without native folders gets the one note on native settings', () => {
  const model = buildModel({ root: fixture('_expo-no-native') }, emptyConfig());
  assert.equal(model.kind, 'expo');
  const notes = model.notChecked.filter((n) => n.what === 'native settings');
  assert.deepEqual(notes, [
    {
      what: 'native settings',
      reason:
        'the native projects are generated by Expo at build time (expo 58.0.0); the checks of native settings were not run',
    },
  ]);
  const report = scan({ root: fixture('_expo-no-native'), now: new Date(0) });
  assert.equal(report.notChecked.filter((n) => n.what === 'native settings').length, 1);
  // Without a lock file, the exact version declared in package.json.
  const noLock = buildModel({ root: fixture('_expo-static') }, emptyConfig());
  assert.deepEqual(
    noLock.notChecked.filter((n) => n.what === 'native settings').map((n) => n.reason),
    ['the native projects are generated by Expo at build time (expo 55.0.0); the checks of native settings were not run'],
  );
  // An app with native folders gets no such note.
  const bare = buildModel({ root: fixture('_android', 'literal') }, emptyConfig());
  assert.equal(bare.notChecked.some((n) => n.what === 'native settings'), false);
});

test('Podfile.properties.json is read with lines; a broken file gives a note', () => {
  const { info, notChecked } = readIos(fixture('_ios-podfile-properties'));
  assert.ok(info?.podfileProperties);
  assert.equal(info.podfileProperties.file, 'ios/Podfile.properties.json');
  // Top-level keys with a string, boolean or number value; the value as text; the first line that holds "<key>".
  assert.deepEqual(info.podfileProperties.values, {
    'expo.jsEngine': { value: 'hermes', line: 2 },
    newArchEnabled: { value: 'false', line: 3 },
    'ios.deploymentTarget': { value: '15.1', line: 4 },
    'apple.privacyManifestAggregationEnabled': { value: 'true', line: 5 },
    buildCacheSize: { value: '3', line: 6 },
  });
  assert.equal(notChecked.some((n) => n.what === 'ios/Podfile.properties.json'), false);
  // No file: null, no note.
  const without = readIos(fixture('_ios-podfile'));
  assert.equal(without.info?.podfileProperties, null);
  assert.equal(without.notChecked.some((n) => n.what === 'ios/Podfile.properties.json'), false);
  // A file that cannot be parsed: null and a note.
  const root = tempDir();
  mkdirSync(join(root, 'ios'));
  writeFileSync(join(root, 'ios', 'Podfile.properties.json'), '{\n  "newArchEnabled": "false",\n');
  const broken = readIos(root);
  assert.equal(broken.info?.podfileProperties, null);
  const notes = broken.notChecked.filter((n) => n.what === 'ios/Podfile.properties.json');
  assert.equal(notes.length, 1);
  assert.match(notes[0]!.reason, /^could not parse: \S/);
  assert.equal(notes[0]!.reason.includes('\n'), false);
});

test('_ios-plist-dotdot: the finding\'s evidence file is ios/App/Info.plist; the SARIF uri is the same; an intended entry with where ios/App/Info.plist accepts it', () => {
  const { info } = readIos(fixture('_ios-plist-dotdot'));
  assert.equal(info?.appPlist, 'App/Info.plist');
  const report = scan({ root: fixture('_ios-plist-dotdot') });
  const locked = report.findings.filter((f) => f.check === 'ios-orientation-locked');
  assert.equal(locked.length, 1);
  assert.deepEqual(
    locked[0]!.evidence.map((e) => e.file),
    ['ios/App/Info.plist'],
  );
  const sarif = JSON.parse(renderSarif(report, { base: '' })) as {
    runs: { results: { ruleId: string; locations: { physicalLocation: { artifactLocation: { uri: string } } }[] }[] }[];
  };
  const uris = sarif.runs[0]!.results
    .filter((r) => r.ruleId === 'ios-orientation-locked')
    .map((r) => r.locations[0]!.physicalLocation.artifactLocation.uri);
  assert.deepEqual(uris, ['ios/App/Info.plist']);

  // The same app with a config file that accepts the plist by its normal path.
  const root = tempDir();
  cpSync(fixture('_ios-plist-dotdot'), root, { recursive: true });
  writeFileSync(
    join(root, '.mobile-modernizer.yml'),
    "intended:\n  - check: ios-orientation-locked\n    where: 'ios/App/Info.plist'\n    reason: 'Portrait is essential.'\n",
  );
  const accepted = scan({ root });
  assert.equal(accepted.findings.some((f) => f.check === 'ios-orientation-locked'), false);
  assert.deepEqual(
    accepted.accepted.filter((f) => f.check === 'ios-orientation-locked').map((f) => f.evidence[0]!.file),
    ['ios/App/Info.plist'],
  );
  assert.deepEqual(accepted.staleConfig, []);
  rmSync(root, { recursive: true, force: true });
});

test('_ios-plist-out-and-back: a plist path that leaves the app\'s folder and comes back gives the evidence file ios/App/Info.plist and no .. in any report', () => {
  // The setting names the app's folder by name, so the app is copied into a folder of that name.
  const parent = tempDir();
  const root = join(parent, 'mm-out-and-back');
  cpSync(fixture('_ios-plist-out-and-back'), root, { recursive: true });
  try {
    const report = scan({ root });
    const locked = report.findings.filter((f) => f.check === 'ios-orientation-locked');
    assert.equal(locked.length, 1);
    assert.deepEqual(
      locked[0]!.evidence.map((e) => e.file),
      ['ios/App/Info.plist'],
    );
    const sarif = renderSarif(report, { base: '' });
    const uris = (
      JSON.parse(sarif) as {
        runs: { results: { ruleId: string; locations: { physicalLocation: { artifactLocation: { uri: string } } }[] }[] }[];
      }
    ).runs[0]!.results
      .filter((r) => r.ruleId === 'ios-orientation-locked')
      .map((r) => r.locations[0]!.physicalLocation.artifactLocation.uri);
    assert.deepEqual(uris, ['ios/App/Info.plist']);
    for (const [name, text] of [
      ['report.json', renderJson(report)],
      ['report.md', renderMarkdown(report)],
      ['report.sarif', sarif],
    ] as const) {
      assert.equal(text.includes('..'), false, name);
      assert.equal(text.includes('mm-out-and-back'), false, name);
    }
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('a plain INFOPLIST_FILE gives the same evidence path as before', () => {
  const report = scan({ root: fixture('ios-orientation-locked', 'portrait-only') });
  const locked = report.findings.filter((f) => f.check === 'ios-orientation-locked');
  assert.ok(locked.length > 0);
  for (const f of locked) assert.deepEqual(f.evidence.map((e) => e.file), ['ios/App/Info.plist']);
});
