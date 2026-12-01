import type { OpenInCallback } from "../../../test-hooks/testing";
import {
  describeCallbacks,
  openInCallbackVerdict,
} from "../../src/sharing/checks/openInCallbackVerdict";

const token = "0F8FE4BC-D62E-45D3-9EEE-0AF73D531905";

function callback(
  kind: OpenInCallback["callback"],
  overrides: Partial<OpenInCallback> = {},
): OpenInCallback {
  return { token, callback: kind, sending: false, retained: true, ...overrides };
}

const handoff: Array<OpenInCallback> = [
  callback("will-begin-sending", { application: "com.apple.Preview" }),
  callback("did-dismiss", { sending: true }),
  callback("did-end-sending", { sending: true }),
];

describe("openInCallbackVerdict", () => {
  it("accepts the send-before-dismiss handoff order with retention through did-end-sending", () => {
    expect(openInCallbackVerdict(handoff, "handed-off")).toEqual({
      summary: "ok",
      sequence:
        "will-begin-sending(com.apple.Preview) > did-dismiss(sending=true) > did-end-sending",
    });
  });

  it("accepts a single dismissal with no send", () => {
    expect(openInCallbackVerdict([callback("did-dismiss")], "dismissed")).toEqual({
      summary: "ok",
      sequence: "did-dismiss(sending=false)",
    });
  });

  it("rejects a dismissal that arrives before the selection", () => {
    const dismissFirst = [
      callback("did-dismiss"),
      callback("will-begin-sending", { application: "com.apple.Preview", retained: false }),
      callback("did-end-sending", { retained: false }),
    ];

    expect(openInCallbackVerdict(dismissFirst, "handed-off").summary).toBe(
      "fail: order, sending, retained",
    );
  });

  it("rejects a handoff whose session was released before sending ended", () => {
    const released = [handoff[0], handoff[1], { ...handoff[2], retained: false }];
    expect(openInCallbackVerdict(released, "handed-off").summary).toBe("fail: retained");
  });

  it("rejects a missing application, a missing did-end-sending and mixed tokens", () => {
    expect(
      openInCallbackVerdict(
        [callback("will-begin-sending"), callback("did-dismiss", { sending: true })],
        "handed-off",
      ).summary,
    ).toBe("fail: count, application");
    expect(
      openInCallbackVerdict(
        [...handoff.slice(0, 2), { ...handoff[2], token: "other" }],
        "handed-off",
      ).summary,
    ).toBe("fail: token");
  });

  it("rejects a dismissal that recorded a send, and an empty log", () => {
    expect(openInCallbackVerdict(handoff, "dismissed").summary).toBe("fail: count, sending");
    expect(openInCallbackVerdict([], "dismissed").summary).toBe("fail: count");
    expect(openInCallbackVerdict([], "handed-off").summary).toBe(
      "fail: count, application, sending",
    );
    expect(describeCallbacks([])).toBe("none");
  });
});
