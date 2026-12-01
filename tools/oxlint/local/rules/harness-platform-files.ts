import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const PLATFORM_FILE = /\.(ios|android)\.harness\.[cm]?[jt]sx?$/u;

const HARNESS_FILE = /\.harness\.[cm]?[jt]sx?$/u;

/** Alias names like `IS_ANDROID` or `isIos`. */
const PLATFORM_ALIAS = /^is_?(android|ios)$/iu;

const TEST_FUNCTIONS = new Set(["describe", "it", "test"]);

const PLATFORMS = ["ios", "android"] as const;

type Os = (typeof PLATFORMS)[number];

type Problem = "platformFile" | "earlyReturn" | "oneSidedRegistration" | "testFunctionByPlatform";

function isPlatformMember(node: ESTree.Node, property: "OS" | "select"): boolean {
  return (
    node.type === "MemberExpression" &&
    !node.computed &&
    node.object.type === "Identifier" &&
    node.object.name === "Platform" &&
    node.property.type === "Identifier" &&
    node.property.name === property
  );
}

/** The platform an alias names, if the node is one. */
function aliasedOs(node: ESTree.Node): Os | undefined {
  const name =
    node.type === "Identifier" ? PLATFORM_ALIAS.exec(node.name)?.[1].toLowerCase() : undefined;

  return name === "ios" || name === "android" ? name : undefined;
}

function isPlatformAlias(node: ESTree.Node): boolean {
  return aliasedOs(node) !== undefined;
}

/** True if the condition or any operand matches. */
function mentions(node: ESTree.Node | null, match: (node: ESTree.Node) => boolean): boolean {
  if (node === null) {
    return false;
  }

  if (match(node)) {
    return true;
  }

  switch (node.type) {
    case "BinaryExpression":
    case "LogicalExpression":
      return mentions(node.left, match) || mentions(node.right, match);
    case "UnaryExpression":
      return mentions(node.argument, match);
    case "CallExpression":
      return node.arguments.some((argument) => mentions(argument, match));
    default:
      return false;
  }
}

/** The condition's value on one platform; undefined if it also depends on `Platform.Version`. */
function valueOn(node: ESTree.Node, os: Os): boolean | undefined {
  const alias = aliasedOs(node);

  if (alias !== undefined) {
    return alias === os;
  }

  switch (node.type) {
    case "UnaryExpression":
      return node.operator === "!" ? negate(valueOn(node.argument, os)) : undefined;
    case "LogicalExpression":
      return combine(node.operator, valueOn(node.left, os), valueOn(node.right, os));
    case "BinaryExpression":
      return compareOs(node, os);
    default:
      return undefined;
  }
}

function negate(value: boolean | undefined): boolean | undefined {
  return value === undefined ? undefined : !value;
}

/** Three-valued `&&` and `||`. */
function combine(
  operator: string,
  left: boolean | undefined,
  right: boolean | undefined,
): boolean | undefined {
  if (operator !== "&&" && operator !== "||") {
    return undefined;
  }

  // A false operand decides `&&`, a true one decides `||`.
  const decisive = operator === "||";

  if (left === decisive || right === decisive) {
    return decisive;
  }

  return left === undefined || right === undefined ? undefined : !decisive;
}

/** `Platform.OS === 'ios'` and similar, on one platform. */
function compareOs(
  node: ESTree.BinaryExpression | ESTree.PrivateInExpression,
  os: Os,
): boolean | undefined {
  const other = isPlatformMember(node.left, "OS") ? node.right : node.left;

  if (!isPlatformMember(node.left, "OS") && !isPlatformMember(node.right, "OS")) {
    return undefined;
  }

  if (other.type !== "Literal") {
    return undefined;
  }

  if (node.operator === "===" || node.operator === "==") {
    return other.value === os;
  }

  return node.operator === "!==" || node.operator === "!=" ? other.value !== os : undefined;
}

/** True if the condition is always `expected` on some platform. */
function decidedOnSomePlatform(test: ESTree.Node, expected: boolean): boolean {
  return PLATFORMS.some((os) => valueOn(test, os) === expected);
}

/** `describe`, `it`, `test`, or a variant like `it.skip` or `it.each(rows)`. */
function isTestFunction(node: ESTree.Node | null): boolean {
  if (node === null) {
    return false;
  }

  if (node.type === "Identifier") {
    return TEST_FUNCTIONS.has(node.name);
  }

  if (node.type === "MemberExpression") {
    return isTestFunction(node.object);
  }

  return node.type === "CallExpression" && isTestFunction(node.callee);
}

function isRegistration(statement: ESTree.Node): boolean {
  return (
    statement.type === "ExpressionStatement" &&
    statement.expression.type === "CallExpression" &&
    isTestFunction(statement.expression.callee)
  );
}

function registersTest(branch: ESTree.Node | null): boolean {
  if (branch === null) {
    return false;
  }

  if (branch.type === "BlockStatement") {
    return branch.body.some(isRegistration);
  }

  return isRegistration(branch);
}

function isBareReturn(branch: ESTree.Node | null): boolean {
  if (branch?.type === "BlockStatement") {
    return branch.body.length === 1 && isBareReturn(branch.body[0]);
  }

  return branch?.type === "ReturnStatement" && branch.argument === null;
}

/** True if the statement is directly inside a `describe`, `it` or `test` callback. */
function isInTestCallback(statement: ESTree.IfStatement): boolean {
  const block = statement.parent;
  const callback = block.type === "BlockStatement" ? block.parent : null;
  const call = callback?.parent;

  return (
    (callback?.type === "ArrowFunctionExpression" || callback?.type === "FunctionExpression") &&
    call?.type === "CallExpression" &&
    isTestFunction(call.callee)
  );
}

/** Platform file: `Platform.OS` or `Platform.select` checks its own platform. */
function platformFileMember(node: ESTree.MemberExpression): Problem | undefined {
  return isPlatformMember(node, "OS") || isPlatformMember(node, "select")
    ? "platformFile"
    : undefined;
}

/** Platform file: a condition on a platform alias checks its own platform. */
function platformFileCondition(test: ESTree.Node): Problem | undefined {
  return mentions(test, isPlatformAlias) ? "platformFile" : undefined;
}

/** Shared file: an `if` that skips or registers a test on one platform only. */
function sharedIfProblem(node: ESTree.IfStatement): Problem | undefined {
  const trueOnAPlatform = decidedOnSomePlatform(node.test, true);
  const falseOnAPlatform = decidedOnSomePlatform(node.test, false);

  const registersOneSided =
    (registersTest(node.consequent) && falseOnAPlatform) ||
    (registersTest(node.alternate) && trueOnAPlatform);

  if (registersOneSided) {
    return "oneSidedRegistration";
  }

  const returnsEarly =
    (isBareReturn(node.consequent) && trueOnAPlatform) ||
    (isBareReturn(node.alternate) && falseOnAPlatform);

  return returnsEarly && isInTestCallback(node) ? "earlyReturn" : undefined;
}

/** Shared file: `Platform.OS === 'android' ? it : it.skip`. */
function sharedChoiceProblem(node: ESTree.ConditionalExpression): Problem | undefined {
  const choosesTest = isTestFunction(node.consequent) || isTestFunction(node.alternate);

  const dependsOnPlatform =
    decidedOnSomePlatform(node.test, true) || decidedOnSomePlatform(node.test, false);

  return choosesTest && dependsOnPlatform ? "testFunctionByPlatform" : undefined;
}

/** Shared file: `Platform.select({ ios: it, android: it.skip })`. */
function sharedSelectProblem(node: ESTree.CallExpression): Problem | undefined {
  const [options] = node.arguments;

  const selectsTest =
    isPlatformMember(node.callee, "select") &&
    options?.type === "ObjectExpression" &&
    options.properties.some(
      (property) => property.type === "Property" && isTestFunction(property.value),
    );

  return selectsTest ? "testFunctionByPlatform" : undefined;
}

/** ADR 0016: one-platform tests live in platform files, which never check their own platform. */
export const harnessPlatformFilesRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep one-platform Harness tests in platform files, and platform checks out of platform files.",
    },
    messages: {
      platformFile:
        "This file only runs on {{platform}}, so it never needs a platform check. Remove it (ADR 0016).",
      earlyReturn:
        "This shared Harness test returns early on one platform. Move it to `<subject>.ios.harness.ts` or `<subject>.android.harness.ts` (ADR 0016).",
      oneSidedRegistration:
        "This shared Harness file registers a test on one platform only. Move the test to `<subject>.ios.harness.ts` or `<subject>.android.harness.ts` (ADR 0016).",
      testFunctionByPlatform:
        "Choosing the test function by platform skips the test instead of moving it. Move it to `<subject>.ios.harness.ts` or `<subject>.android.harness.ts` (ADR 0016).",
    },
  },
  createOnce(context) {
    // The platform file's platform; undefined in a shared file.
    let platform: string | undefined;

    const report = (node: ESTree.Node, problem: Problem | undefined) => {
      if (problem !== undefined) {
        context.report({ node, messageId: problem, data: { platform: platform ?? "" } });
      }
    };

    return {
      before() {
        platform = PLATFORM_FILE.exec(context.filename)?.[1];

        return platform !== undefined || HARNESS_FILE.test(context.filename);
      },
      MemberExpression(node) {
        report(node, platform === undefined ? undefined : platformFileMember(node));
      },
      IfStatement(node) {
        report(
          node,
          platform === undefined ? sharedIfProblem(node) : platformFileCondition(node.test),
        );
      },
      ConditionalExpression(node) {
        report(
          node,
          platform === undefined ? sharedChoiceProblem(node) : platformFileCondition(node.test),
        );
      },
      CallExpression(node) {
        report(node, platform === undefined ? sharedSelectProblem(node) : undefined);
      },
    };
  },
});
