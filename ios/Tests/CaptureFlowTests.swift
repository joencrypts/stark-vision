import Foundation

@main
struct CaptureFlowTests {
    static func main() {
        var flow = CaptureFlow()
        precondition(flow.source == .glasses && !flow.active)

        // No camera can produce an attachment before permission and preview.
        flow.start(now: 0)
        let first = flow.id
        precondition(!flow.acceptFrame(for: first, now: 1))
        flow.select(.phone)
        precondition(flow.source == .glasses)
        flow.checkedPermission(false, for: first)
        precondition(flow.phase == .needsPermission && !flow.keepSessionForPermission)
        flow.requestPermission()
        precondition(flow.keepSessionForPermission && !flow.timedOut(now: 50))
        flow.approved(for: first)
        precondition(flow.keepSessionForPermission && !flow.acceptFrame(for: first, now: 60))
        flow.resume(now: 61)
        precondition(!flow.keepSessionForPermission && !flow.timedOut(now: 62))
        precondition(flow.acceptFrame(for: first, now: 62))
        precondition(!flow.acceptFrame(for: first, now: 62.01))
        precondition(flow.freshFrame(now: 63) && !flow.freshFrame(now: 63.5))
        precondition(flow.timedOut(now: 67))
        flow.stop()
        precondition(!flow.active && !flow.freshFrame(now: 63) && flow.source == .glasses)

        // Disconnect, denial or Stop invalidates in-flight work, including a late Meta AI grant.
        flow.start(now: 70)
        let cancelled = flow.id
        flow.checkedPermission(false, for: cancelled)
        flow.requestPermission()
        flow.stop()
        flow.start(now: 71)
        flow.approved(for: cancelled)
        flow.checkedPermission(true, for: first)
        flow.resume(now: 72)
        precondition(flow.phase == .connecting && !flow.acceptFrame(for: first, now: 73))
        precondition(!flow.timedOut(now: 101))
        precondition(flow.timedOut(now: 106))
        flow.stop()
        precondition(flow.source == .glasses)

        // A persistent grant can preview after an explicit start. Never accept a stale frame.
        flow.start(now: 100)
        flow.checkedPermission(true, for: flow.id)
        precondition(!flow.acceptFrame(for: first, now: 101))
        precondition(flow.acceptFrame(for: flow.id, now: 101))
        flow.stop()
        flow.select(.phone)
        precondition(!flow.active && flow.source == .phone)
        flow.start(now: 110)
        precondition(flow.phase == .starting && !flow.keepSessionForPermission)
        precondition(!flow.acceptFrame(for: first, now: 111))
        precondition(flow.acceptFrame(for: flow.id, now: 111))
        flow.stop()
        flow.select(.glasses)
        precondition(flow.phase == .idle && flow.source == .glasses)

        let scheme = "starkvision://"
        let callback = URL(string: "StarkVision://callback?metaWearablesAction=register")!
        precondition(CaptureFlow.acceptsCallback(callback, scheme: scheme))
        precondition(!CaptureFlow.acceptsCallback(callback, scheme: nil))
        precondition(!CaptureFlow.acceptsCallback(callback, scheme: "other://"))
        precondition(!CaptureFlow.acceptsCallback(URL(string: "starkvision://settings")!, scheme: scheme))
        precondition(!CaptureFlow.acceptsCallback(URL(string: "starkvision://x?a=metaWearablesAction")!, scheme: scheme))
        print("Glasses-first capture, permission handoff, stale callback and timeout tests passed")
    }
}
