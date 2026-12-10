import SwiftUI

struct ContentView: View {
    @EnvironmentObject private var tool: ToolModel

    var body: some View {
        ZStack {
            Ati.groundGradient.ignoresSafeArea()
            GeometryReader { geo in
                if geo.size.width > geo.size.height {
                    landscape
                } else {
                    portrait
                }
            }
        }
        .preferredColorScheme(.dark)
        .confirmationDialog("Tool button", isPresented: $tool.buttonMenuShown, titleVisibility: .visible) {
            ForEach(ButtonAction.allCases) { action in
                Button(action.label) { tool.buttonChoice(action) }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("What do you want to do?")
        }
    }

    /// Portrait: one column, everything scrolls.
    private var portrait: some View {
        ScrollView {
            VStack(spacing: 14) {
                Header()
                CameraPanel()
                panels
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
    }

    /// Landscape: header and camera stay in view on the left, the rest
    /// scrolls on the right.
    private var landscape: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(spacing: 14) {
                Header()
                CameraPanel()
                Spacer(minLength: 0)
            }
            .padding(.bottom, 12)
            .frame(maxWidth: .infinity)
            ScrollView {
                VStack(spacing: 14) {
                    panels
                }
                .padding(.top, 8)
                .padding(.bottom, 24)
            }
            .frame(maxWidth: .infinity)
        }
        .padding(.horizontal, 16)
    }

    @ViewBuilder private var panels: some View {
        DepthPanel()
        IlluminationPanel()
        HStack(spacing: 14) {
            PicturesTile()
            CameraTile()
        }
        EventLogPanel()
    }
}

// MARK: - Header

private struct Header: View {
    @EnvironmentObject private var tool: ToolModel

    var body: some View {
        HStack(spacing: 12) {
            Image("ATILogo")
                .resizable()
                .scaledToFit()
                .frame(height: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text("BrakeWise Plus")
                    .font(.title2.weight(.bold))
                    .foregroundStyle(.white)
                Text("Tread depth and camera from the tool")
                    .font(.caption)
                    .foregroundStyle(Ati.dim)
                    .lineLimit(1)
            }
            Spacer(minLength: 4)
            HStack(spacing: 8) {
                StatusDot(color: tool.toolReachable ? Ati.ok : Ati.dim, pulse: tool.toolReachable)
                Text(tool.toolReachable ? "Connected" : "No tool")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Ati.ink)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .glass(radius: 18)
        }
        .padding(.top, 8)
    }
}

// MARK: - Camera

private struct CameraPanel: View {
    @EnvironmentObject private var tool: ToolModel

    var body: some View {
        // A fixed 4:3 box (the camera's shape) with the picture laid over it,
        // so a filling image can never stretch the panel.
        Color.black
            .aspectRatio(4.0 / 3.0, contentMode: .fit)
            .overlay {
                videoLayer
            }
            .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
            .overlay(alignment: .topLeading) {
            HStack(spacing: 8) {
                StatusDot(color: tool.streaming ? Ati.ok : Ati.dim, size: 8, pulse: tool.streaming)
                Text(statusLabel)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.white)
                    .lineLimit(1)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(Capsule().fill(Color(hex: 0x020810, alpha: 0.7)))
            .padding(10)
        }
        .overlay(alignment: .topTrailing) {
            Segmented(
                options: CameraChoice.allCases,
                selection: Binding(get: { tool.selectedCamera }, set: { tool.selectCamera($0) }),
                label: { $0.label },
                dark: true
            )
            .padding(10)
        }
        .overlay(alignment: .bottomTrailing) {
            if tool.streaming {
                Button(action: tool.takePicture) {
                    HStack(spacing: 8) {
                        if tool.takingPicture {
                            ProgressView().tint(.white)
                        } else {
                            Image(systemName: "camera.fill")
                        }
                        Text(tool.takingPicture ? "Taking…" : "Take picture")
                            .fontWeight(.semibold)
                    }
                    .foregroundStyle(.white)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 11)
                    .background(Capsule().fill(Ati.cta))
                    .shadow(color: .black.opacity(0.4), radius: 8, y: 3)
                }
                .disabled(tool.takingPicture)
                .padding(12)
            }
        }
        .padding(10)
        .glass()
    }

    @ViewBuilder private var videoLayer: some View {
        ZStack {
            if let frame = tool.frame, tool.streaming {
                Image(uiImage: frame)
                    .resizable()
                    .scaledToFill()
                    // Report the box's size, not the filled image's, so the
                    // brackets below sit on the visible corners.
                    .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity)
                    .clipped()
            } else {
                Ati.well
                VStack(spacing: 10) {
                    ZStack {
                        Circle().fill(Ati.cta.opacity(0.18)).frame(width: 64, height: 64)
                        Image(systemName: "camera")
                            .font(.system(size: 24, weight: .semibold))
                            .foregroundStyle(Ati.lightBlue)
                    }
                    Text("No camera").font(.headline).foregroundStyle(.white)
                    Text(tool.toolReachable
                         ? "The tool is connected but its camera isn't streaming yet"
                         : "Connect the BrakeWise tool to the iPhone's USB port")
                        .font(.footnote)
                        .foregroundStyle(Ati.dim)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }
            }
            if tool.streaming { ViewfinderBrackets() }
        }
    }

    private var statusLabel: String {
        guard tool.streaming else { return "No camera" }
        let lens = tool.lens.map { "Lens \($0)" } ?? tool.selectedCamera.label
        return lens
    }
}

/// Light Blue corner brackets, as on the tablet app.
private struct ViewfinderBrackets: View {
    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width, h = geo.size.height, len: CGFloat = 24, inset: CGFloat = 6
            Path { p in
                for (x, y, dx, dy) in [(inset, inset, 1.0, 1.0), (w - inset, inset, -1.0, 1.0),
                                       (inset, h - inset, 1.0, -1.0), (w - inset, h - inset, -1.0, -1.0)] {
                    p.move(to: CGPoint(x: x + dx * len, y: y))
                    p.addLine(to: CGPoint(x: x, y: y))
                    p.addLine(to: CGPoint(x: x, y: y + dy * len))
                }
            }
            .stroke(Ati.lightBlue.opacity(0.8), style: StrokeStyle(lineWidth: 3, lineCap: .round))
        }
        .allowsHitTesting(false)
    }
}

// MARK: - Tread depth

private struct DepthPanel: View {
    @EnvironmentObject private var tool: ToolModel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            PanelHeader(icon: "gauge.with.dots.needle.33percent", title: "Tread depth",
                        sub: "Reported by the tool's encoder") {
                if tool.depthMm != nil { Pill(text: "Live", color: Ati.ok, dot: true) }
            }
            // The reading gets the full width on its own line so values like
            // "13.31 mm" never wrap; captions and the unit switch sit below.
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(tool.depthMm.map { tool.unit.value($0) } ?? "--.--")
                        .font(.system(size: 52, weight: .bold, design: .rounded).monospacedDigit())
                        .foregroundStyle(tool.depthMm == nil ? Ati.dim : .white)
                        .contentTransition(.numericText())
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(tool.unit.suffix)
                        .font(.title3)
                        .foregroundStyle(Ati.dim)
                        .lineLimit(1)
                        .fixedSize()
                }
                HStack(alignment: .bottom, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(tool.depthMm == nil ? "Waiting for a reading" : "Probe pushed in")
                            .font(.caption)
                            .foregroundStyle(Ati.dim)
                            .lineLimit(1)
                        if let recorded = tool.recordedDepthMm {
                            Text(tool.recordedDepthValid
                                 ? "Recorded: \(tool.unit.value(recorded)) \(tool.unit.suffix)"
                                 : "Recorded: invalid")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(tool.recordedDepthValid ? Ati.ok : Ati.dim)
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                        }
                    }
                    Spacer(minLength: 0)
                    Segmented(
                        options: DepthUnit.allCases,
                        selection: Binding(get: { tool.unit }, set: { tool.unit = $0 }),
                        label: { $0.label }
                    )
                    .fixedSize()
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Ati.well))
        }
        .padding(16)
        .glass()
    }
}

// MARK: - Illumination

private struct IlluminationPanel: View {
    @EnvironmentObject private var tool: ToolModel
    @State private var dragging: Double?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            PanelHeader(icon: "sun.max", title: "Illumination") {
                Text("\(tool.ledPercent)%")
                    .font(.title3.weight(.semibold).monospacedDigit())
                    .foregroundStyle(.white)
            }
            Slider(
                value: Binding(
                    get: { dragging ?? Double(tool.ledPercent) },
                    set: { v in
                        dragging = v
                        tool.setLED(Int(v.rounded()))
                    }
                ),
                in: 0...100,
                onEditingChanged: { editing in if !editing { dragging = nil } }
            )
            .tint(Ati.lightBlue)
            HStack(spacing: 8) {
                ForEach([0, 25, 50, 75, 100], id: \.self) { level in
                    let selected = level == tool.ledPercent
                    Button {
                        tool.setLED(level)
                    } label: {
                        Text(level == 0 ? "Off" : "\(level)%")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                            .foregroundStyle(selected ? .white : Ati.ink)
                            .background(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .fill(selected ? Ati.cta : .clear)
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .strokeBorder(selected ? .clear : Ati.line, lineWidth: 1)
                            )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(16)
        .glass()
    }
}

// MARK: - Tiles

private struct StatTile: View {
    let caption: String
    let value: String
    let note: String
    let icon: String
    var dim = false

    var body: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 3) {
                Text(caption).font(.caption).foregroundStyle(Ati.dim)
                Text(value)
                    .font(.title2.weight(.bold).monospacedDigit())
                    .foregroundStyle(dim ? Ati.dim : .white)
                Text(note).font(.caption).foregroundStyle(Ati.dim).lineLimit(1)
            }
            Spacer(minLength: 4)
            Image(systemName: icon)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 40, height: 40)
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Ati.cta))
        }
        .padding(14)
        .frame(maxWidth: .infinity)
        .glass()
    }
}

private struct PicturesTile: View {
    @EnvironmentObject private var tool: ToolModel

    var body: some View {
        StatTile(caption: "Pictures", value: "\(tool.pictures)", note: "Taken this session", icon: "camera")
    }
}

private struct CameraTile: View {
    @EnvironmentObject private var tool: ToolModel

    var body: some View {
        StatTile(
            caption: "Camera",
            value: tool.selectedCamera.label,
            note: tool.streaming ? "Live" : "Not streaming",
            icon: "scope",
            dim: !tool.streaming
        )
    }
}

// MARK: - Event log

private struct EventLogPanel: View {
    @EnvironmentObject private var tool: ToolModel

    private static let time: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "HH:mm:ss.SSS"
        return f
    }()

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            PanelHeader(icon: "list.bullet", title: "Event log",
                        sub: tool.log.isEmpty ? "Tool link, commands and pictures" : "\(tool.log.count) entries, newest first") {
                Button("Clear", action: tool.clearLog)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Ati.lightBlue)
                    .disabled(tool.log.isEmpty)
            }
            VStack(spacing: 0) {
                if tool.log.isEmpty {
                    Text("No events yet")
                        .font(.footnote)
                        .foregroundStyle(Ati.dim)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 24)
                } else {
                    ForEach(tool.log.prefix(40)) { line in
                        HStack(alignment: .top, spacing: 8) {
                            Text(Self.time.string(from: line.time)).foregroundStyle(Ati.dim)
                            Text(tag(line.kind).0)
                                .fontWeight(.semibold)
                                .foregroundStyle(tag(line.kind).1)
                                .frame(width: 34, alignment: .leading)
                            Text(line.text)
                                .foregroundStyle(line.kind == .err ? Ati.bad : Ati.ink)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .font(.system(size: 11, design: .monospaced))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(line.kind == .err ? Ati.bad.opacity(0.1) : .clear)
                        Rectangle().fill(Ati.hairline).frame(height: 1)
                    }
                }
            }
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Ati.well))
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .padding(16)
        .glass()
    }

    private func tag(_ kind: LogLine.Kind) -> (String, Color) {
        switch kind {
        case .link: return ("LINK", Ati.lightBlue)
        case .cam: return ("CAM", Ati.ink2)
        case .cmd: return ("CMD", Ati.cta)
        case .evt: return ("EVT", Ati.ok)
        case .err: return ("ERR", Ati.bad)
        }
    }
}
