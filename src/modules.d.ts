// Type declarations for the members of untyped packages that the scanner uses.

declare module 'xcode' {
  /** A section of the project's objects: id → object, plus `<id>_comment` → comment string. */
  export type XcodeSection = Record<string, unknown>;
  export interface XcodeProject {
    parseSync(): XcodeProject;
    hash: { project: { rootObject?: string } };
    pbxProjectSection(): XcodeSection | undefined;
    pbxNativeTargetSection(): XcodeSection | undefined;
    pbxXCConfigurationList(): XcodeSection | undefined;
    pbxXCBuildConfigurationSection(): XcodeSection | undefined;
  }
  const xcode: { project(pbxprojPath: string): XcodeProject };
  export default xcode;
}

declare module 'hermes-parser' {
  export interface HermesParserOptions {
    babel?: boolean;
    flow?: 'all' | 'detect';
    sourceType?: 'module' | 'script' | 'unambiguous';
    allowReturnOutsideFunction?: boolean;
    tokens?: boolean;
  }
  /** With `babel: true` the result is a Babel-format `File` node. */
  export function parse(code: string, options?: HermesParserOptions): unknown;
}
