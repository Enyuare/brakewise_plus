import SwiftUI

/// ATI navy palette, the same values as the Android app's theme (Color.kt).
enum Ati {
    static let darkBlue = Color(hex: 0x0F477B)
    static let lightBlue = Color(hex: 0x00B1E8)   // highlight
    static let cta = Color(hex: 0x0077C8)         // accent / buttons
    static let groundTop = Color(hex: 0x06142A)
    static let ground = Color(hex: 0x030A14)
    static let panelA = Color(hex: 0x10263E, alpha: 0.88)
    static let panelB = Color(hex: 0x081626, alpha: 0.72)
    static let surface3 = Color(hex: 0x16304A)
    static let well = Color(hex: 0x020810, alpha: 0.72)
    static let hairline = Color(hex: 0xAAC8E6, alpha: 0.09)
    static let line = Color(hex: 0x4A6888)
    static let ink = Color(hex: 0xD8E8F5)
    static let ink2 = Color(hex: 0xAFC4D8)
    static let dim = Color(hex: 0x8FA6BD)
    static let ok = Color(hex: 0x22C55E)
    static let warn = Color(hex: 0xF59E0B)
    static let bad = Color(hex: 0xEF4444)

    static let groundGradient = LinearGradient(
        colors: [darkBlue.opacity(0.55), groundTop, ground],
        startPoint: .top,
        endPoint: .bottom
    )
}

extension Color {
    init(hex: UInt32, alpha: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: alpha
        )
    }
}

/// Glass panel: the translucent navy card every section sits on.
struct Glass: ViewModifier {
    var radius: CGFloat = 22

    func body(content: Content) -> some View {
        content
            .background(
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .fill(LinearGradient(colors: [Ati.panelA, Ati.panelB], startPoint: .top, endPoint: .bottom))
            )
            .overlay(
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .strokeBorder(Ati.hairline, lineWidth: 1)
            )
            .shadow(color: .black.opacity(0.35), radius: 14, y: 6)
    }
}

extension View {
    func glass(radius: CGFloat = 22) -> some View { modifier(Glass(radius: radius)) }
}

/// Section header: icon, title, optional subtitle, optional trailing control.
struct PanelHeader<Trailing: View>: View {
    let icon: String
    let title: String
    var sub: String? = nil
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Ati.lightBlue)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.headline).foregroundStyle(.white)
                if let sub {
                    Text(sub).font(.caption).foregroundStyle(Ati.dim).lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            trailing()
        }
    }
}

extension PanelHeader where Trailing == EmptyView {
    init(icon: String, title: String, sub: String? = nil) {
        self.init(icon: icon, title: title, sub: sub) { EmptyView() }
    }
}

/// Small colored status lamp with a soft glow; pulses when live.
struct StatusDot: View {
    let color: Color
    var size: CGFloat = 10
    var pulse = false
    @State private var on = false

    var body: some View {
        Circle()
            .fill(color)
            .frame(width: size, height: size)
            .shadow(color: color.opacity(0.8), radius: on ? 6 : 2)
            .opacity(pulse && on ? 0.55 : 1)
            .onAppear {
                guard pulse else { return }
                withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { on = true }
            }
    }
}

/// Rounded pill: a tone-colored label ("Live", "USB").
struct Pill: View {
    let text: String
    var color: Color = Ati.lightBlue
    var dot = false

    var body: some View {
        HStack(spacing: 6) {
            if dot { StatusDot(color: color, size: 6, pulse: true) }
            Text(text).font(.caption.weight(.semibold)).foregroundStyle(color)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Capsule().fill(color.opacity(0.14)))
    }
}

/// Two- or more-way switch in the ATI style (mm/32nds, Front/Side).
struct Segmented<T: Hashable & Identifiable>: View {
    let options: [T]
    @Binding var selection: T
    let label: (T) -> String
    var dark = false

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options) { option in
                let selected = option == selection
                Text(label(option))
                    .font(.subheadline.weight(selected ? .semibold : .regular))
                    .foregroundStyle(selected ? .white : Ati.ink2)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 7)
                    .background(Capsule().fill(selected ? Ati.cta : .clear))
                    .contentShape(Capsule())
                    .onTapGesture {
                        withAnimation(.easeOut(duration: 0.18)) { selection = option }
                    }
            }
        }
        .padding(3)
        .background(Capsule().fill(dark ? Color(hex: 0x020810, alpha: 0.7) : Ati.well))
    }
}
