// The path algorithms are ported from Node.js `path.posix` (MIT).
// Copyright Joyent, Inc. and other Node contributors.
//
// Permission is hereby granted, free of charge, to any person obtaining a
// copy of this software and associated documentation files (the
// "Software"), to deal in the Software without restriction, including
// without limitation the rights to use, copy, modify, merge, publish,
// distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the
// following conditions:
//
// The above copyright notice and this permission notice shall be included
// in all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
// OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
// NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
// USE OR OTHER DEALINGS IN THE SOFTWARE.

import type { PathInfo } from "../types/PathInfo";

/**
 * POSIX path string algorithms with Node.js semantics, operating on decoded
 * paths without a scheme. `Paths` layers URI handling on top.
 */

/** Resolve `.` and `..` segments and collapse repeated slashes. */
function normalizeString(path: string, allowAboveRoot: boolean): string {
  let result = "";
  let lastSegmentLength = 0;
  let lastSlash = -1;
  let dots = 0;
  let code = "";

  for (let index = 0; index <= path.length; ++index) {
    if (index < path.length) {
      code = path.charAt(index);
    } else if (code === "/") {
      break;
    } else {
      code = "/";
    }

    if (code === "/") {
      if (lastSlash === index - 1 || dots === 1) {
        // Empty segment or a lone `.`: nothing to add.
      } else if (dots === 2) {
        if (
          result.length < 2 ||
          lastSegmentLength !== 2 ||
          result.at(-1) !== "." ||
          result.at(-2) !== "."
        ) {
          if (result.length > 2) {
            const lastSlashIndex = result.lastIndexOf("/");

            if (lastSlashIndex === -1) {
              result = "";
              lastSegmentLength = 0;
            } else {
              result = result.slice(0, lastSlashIndex);
              lastSegmentLength = result.length - 1 - result.lastIndexOf("/");
            }

            lastSlash = index;
            dots = 0;
            continue;
          } else if (result.length !== 0) {
            result = "";
            lastSegmentLength = 0;
            lastSlash = index;
            dots = 0;
            continue;
          }
        }

        if (allowAboveRoot) {
          result += result.length > 0 ? "/.." : "..";
          lastSegmentLength = 2;
        }
      } else {
        if (result.length > 0) {
          result += `/${path.slice(lastSlash + 1, index)}`;
        } else {
          result = path.slice(lastSlash + 1, index);
        }

        lastSegmentLength = index - lastSlash - 1;
      }

      lastSlash = index;
      dots = 0;
    } else if (code === "." && dots !== -1) {
      ++dots;
    } else {
      dots = -1;
    }
  }

  return result;
}

/** Resolve segments right to left into an absolute path when one of them is absolute. */
export function resolve(...segments: Array<string>): string {
  let resolvedPath = "";
  let resolvedAbsolute = false;

  for (let index = segments.length - 1; index >= 0 && !resolvedAbsolute; index--) {
    const segment = segments[index];

    if (segment === undefined || segment.length === 0) {
      continue;
    }

    resolvedPath = `${segment}/${resolvedPath}`;
    resolvedAbsolute = segment.charAt(0) === "/";
  }

  resolvedPath = normalizeString(resolvedPath, !resolvedAbsolute);

  if (resolvedAbsolute) {
    return `/${resolvedPath}`;
  }

  return resolvedPath.length > 0 ? resolvedPath : ".";
}

export function normalize(path: string): string {
  if (path.length === 0) {
    return ".";
  }

  const isAbsolutePath = path.charAt(0) === "/";
  const trailingSeparator = path.at(-1) === "/";
  let normalized = normalizeString(path, !isAbsolutePath);

  if (normalized.length === 0) {
    if (isAbsolutePath) {
      return "/";
    }

    return trailingSeparator ? "./" : ".";
  }

  if (trailingSeparator) {
    normalized += "/";
  }

  return isAbsolutePath ? `/${normalized}` : normalized;
}

export function isAbsolute(path: string): boolean {
  return path.length > 0 && path.charAt(0) === "/";
}

export function join(...segments: Array<string>): string {
  const parts = segments.filter((segment) => segment.length > 0);

  if (parts.length === 0) {
    return ".";
  }

  return normalize(parts.join("/"));
}

export function relative(from: string, to: string): string {
  if (from === to) {
    return "";
  }

  const resolvedFrom = resolve(from);
  const resolvedTo = resolve(to);

  if (resolvedFrom === resolvedTo) {
    return "";
  }

  const fromStart = 1;
  const fromEnd = resolvedFrom.length;
  const fromLength = fromEnd - fromStart;
  const toStart = 1;
  const toLength = resolvedTo.length - toStart;

  const length = fromLength < toLength ? fromLength : toLength;
  let lastCommonSeparator = -1;
  let index = 0;

  for (; index < length; index++) {
    const fromChar = resolvedFrom.charAt(fromStart + index);

    if (fromChar !== resolvedTo.charAt(toStart + index)) {
      break;
    } else if (fromChar === "/") {
      lastCommonSeparator = index;
    }
  }

  if (index === length) {
    if (toLength > length) {
      if (resolvedTo.charAt(toStart + index) === "/") {
        // `from` is an exact ancestor of `to`.
        return resolvedTo.slice(toStart + index + 1);
      }

      if (index === 0) {
        // `from` is the root.
        return resolvedTo.slice(toStart + index);
      }
    } else if (fromLength > length) {
      if (resolvedFrom.charAt(fromStart + index) === "/") {
        // `to` is an exact ancestor of `from`.
        lastCommonSeparator = index;
      } else if (index === 0) {
        // `to` is the root.
        lastCommonSeparator = 0;
      }
    }
  }

  let out = "";

  for (index = fromStart + lastCommonSeparator + 1; index <= fromEnd; ++index) {
    if (index === fromEnd || resolvedFrom.charAt(index) === "/") {
      out += out.length === 0 ? ".." : "/..";
    }
  }

  return `${out}${resolvedTo.slice(toStart + lastCommonSeparator)}`;
}

export function dirname(path: string): string {
  if (path.length === 0) {
    return ".";
  }

  const hasRoot = path.charAt(0) === "/";
  let end = -1;
  let matchedSlash = true;

  for (let index = path.length - 1; index >= 1; --index) {
    if (path.charAt(index) === "/") {
      if (!matchedSlash) {
        end = index;
        break;
      }
    } else {
      matchedSlash = false;
    }
  }

  if (end === -1) {
    return hasRoot ? "/" : ".";
  }

  if (hasRoot && end === 1) {
    return "//";
  }

  return path.slice(0, end);
}

export function basename(path: string, suffix?: string): string {
  let start = 0;
  let end = -1;
  let matchedSlash = true;

  if (suffix !== undefined && suffix.length > 0 && suffix.length <= path.length) {
    if (suffix === path) {
      return "";
    }

    let suffixIndex = suffix.length - 1;
    let firstNonSlashEnd = -1;

    for (let index = path.length - 1; index >= 0; --index) {
      const code = path.charAt(index);

      if (code === "/") {
        if (!matchedSlash) {
          start = index + 1;
          break;
        }
      } else {
        if (firstNonSlashEnd === -1) {
          matchedSlash = false;
          firstNonSlashEnd = index + 1;
        }

        if (suffixIndex >= 0) {
          if (code === suffix.charAt(suffixIndex)) {
            if (--suffixIndex === -1) {
              end = index;
            }
          } else {
            suffixIndex = -1;
            end = firstNonSlashEnd;
          }
        }
      }
    }

    if (start === end) {
      end = firstNonSlashEnd;
    } else if (end === -1) {
      end = path.length;
    }

    return path.slice(start, end);
  }

  for (let index = path.length - 1; index >= 0; --index) {
    if (path.charAt(index) === "/") {
      if (!matchedSlash) {
        start = index + 1;
        break;
      }
    } else if (end === -1) {
      matchedSlash = false;
      end = index + 1;
    }
  }

  if (end === -1) {
    return "";
  }

  return path.slice(start, end);
}

export function extname(path: string): string {
  let startDot = -1;
  let startPart = 0;
  let end = -1;
  let matchedSlash = true;
  // 0: nothing seen before the dot; 1: only dots; -1: a regular character.
  let preDotState = 0;

  for (let index = path.length - 1; index >= 0; --index) {
    const code = path.charAt(index);

    if (code === "/") {
      if (!matchedSlash) {
        startPart = index + 1;
        break;
      }

      continue;
    }

    if (end === -1) {
      matchedSlash = false;
      end = index + 1;
    }

    if (code === ".") {
      if (startDot === -1) {
        startDot = index;
      } else if (preDotState !== 1) {
        preDotState = 1;
      }
    } else if (startDot !== -1) {
      preDotState = -1;
    }
  }

  if (
    startDot === -1 ||
    end === -1 ||
    preDotState === 0 ||
    (preDotState === 1 && startDot === end - 1 && startDot === startPart + 1)
  ) {
    return "";
  }

  return path.slice(startDot, end);
}

export function parse(path: string): PathInfo {
  const info: PathInfo = { root: "", dir: "", base: "", ext: "", name: "" };

  if (path.length === 0) {
    return info;
  }

  const isAbsolutePath = path.charAt(0) === "/";
  const start = isAbsolutePath ? 1 : 0;

  if (isAbsolutePath) {
    info.root = "/";
  }

  let startDot = -1;
  let startPart = 0;
  let end = -1;
  let matchedSlash = true;
  let preDotState = 0;

  for (let index = path.length - 1; index >= start; --index) {
    const code = path.charAt(index);

    if (code === "/") {
      if (!matchedSlash) {
        startPart = index + 1;
        break;
      }

      continue;
    }

    if (end === -1) {
      matchedSlash = false;
      end = index + 1;
    }

    if (code === ".") {
      if (startDot === -1) {
        startDot = index;
      } else if (preDotState !== 1) {
        preDotState = 1;
      }
    } else if (startDot !== -1) {
      preDotState = -1;
    }
  }

  if (end !== -1) {
    const nameStart = startPart === 0 && isAbsolutePath ? 1 : startPart;

    if (
      startDot === -1 ||
      preDotState === 0 ||
      (preDotState === 1 && startDot === end - 1 && startDot === startPart + 1)
    ) {
      info.base = path.slice(nameStart, end);
      info.name = info.base;
    } else {
      info.name = path.slice(nameStart, startDot);
      info.base = path.slice(nameStart, end);
      info.ext = path.slice(startDot, end);
    }
  }

  if (startPart > 0) {
    info.dir = path.slice(0, startPart - 1);
  } else if (isAbsolutePath) {
    info.dir = "/";
  }

  return info;
}
