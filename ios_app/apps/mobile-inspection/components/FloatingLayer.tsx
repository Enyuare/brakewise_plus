import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { ScrollView, View, type ScrollViewProps } from "react-native";

/**
 * What floats over a scroll view's content without moving it: a field's
 * suggestion list.
 *
 * Why not draw the list inside its field's container? To float above the
 * fields after it, the container would need a zIndex, and on the new
 * architecture adding one changes the native views around the field: a
 * layout-only view becomes a real one, and siblings are reordered by zIndex.
 * The focused input is taken out of the window and put back, loses focus,
 * and the keyboard closes. So a field's own views never change: what floats
 * is drawn as the scroll content's last child, on top of everything, placed
 * under the field, and it scrolls with the content.
 */
export interface FloatingLayer {
  /**
   * Shows `content` just under `anchor` (a view in the scroll content),
   * replacing what `owner` showed before. One owner's content at a time.
   */
  show(owner: object, anchor: View | null, content: ReactNode): void;
  /** Takes away what `owner` shows, if it's still showing. */
  hide(owner: object): void;
}

export const FloatingLayerContext = createContext<FloatingLayer | null>(null);

/**
 * Android only: keeps what floats on top of the fields for touches, not just
 * drawing. Android hands a touch to raised (elevated) views first, and
 * NativeWind's `shadow-*` classes raise views on Android (`shadow-sm` is
 * elevation 1: the field cards, the Start Inspection button). Below them,
 * a list's rows still showed on top, but a drag that started over a card
 * went to the card, so the page scrolled instead of the list. Higher than
 * the screens' shadows (up to `shadow-lg`, 8), and it draws no shadow of
 * its own: the layer has no background.
 */
const FLOATING_ELEVATION = 8;

interface Floating {
  owner: object;
  content: ReactNode;
  /** In the scroll content's coordinates; null until measured. */
  place: { left: number; top: number; width: number } | null;
}

/**
 * The layer for a scroll view. Give it the scroll view's content
 * (`innerViewRef={contentRef}`), provide `floatingLayer` to the fields
 * (FloatingLayerContext), and render `floatingView` as the content's last
 * child. `floatingRef` and `floatingHeight` (0 while nothing floats) are for
 * scrolling it into view and making room for it.
 *
 * Call it in a scroll view component that gets its fields as `children`
 * (FloatingLayerScrollView, KeyboardAwareScrollView), never where the
 * fields are drawn: showing a list re-renders the caller, which would draw
 * the fields again and show the list again, forever.
 */
export function useFloatingLayer() {
  const contentRef = useRef<View>(null);
  const floatingRef = useRef<View>(null);
  const [floating, setFloating] = useState<Floating | null>(null);
  const [height, setHeight] = useState(0);

  const floatingLayer = useMemo<FloatingLayer>(
    () => ({
      show(owner, anchor, content) {
        // Keep the last place until it's measured again: no jump while typing.
        setFloating((current) => ({
          owner,
          content,
          place: current?.owner === owner ? current.place : null,
        }));
        const container = contentRef.current;
        if (!anchor || !container) return;
        // Measured from the shadow tree, synchronously on the new architecture.
        anchor.measureLayout(container, (left, top, width, anchorHeight) => {
          setFloating((current) =>
            current?.owner === owner
              ? { ...current, place: { left, top: top + anchorHeight, width } }
              : current,
          );
        });
      },
      hide(owner) {
        setFloating((current) => (current?.owner === owner ? null : current));
      },
    }),
    [],
  );

  const floatingView = floating ? (
    <View
      ref={floatingRef}
      style={[
        { position: "absolute", elevation: FLOATING_ELEVATION },
        floating.place ??
          // Not measured (yet): drawn, but not seen in the wrong place.
          { left: 0, right: 0, opacity: 0 },
      ]}
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
    >
      {floating.content}
    </View>
  ) : null;

  return {
    floatingLayer,
    // ScrollView types `innerViewRef` as never null; like any ref, it is
    // until the content mounts, and show() checks.
    contentRef: contentRef as RefObject<View>,
    floatingView,
    floatingRef,
    floatingHeight: floating ? height : 0,
  };
}

/**
 * Floats `children` just under `anchorRef`'s view while mounted, in the
 * nearest floating layer; it draws nothing where it's placed, so the
 * field's own views don't change. Outside a layer, `children` are drawn in
 * place instead (pushing what's below down).
 */
export function FloatUnder({
  anchorRef,
  children,
}: {
  anchorRef: RefObject<View | null>;
  children: ReactNode;
}) {
  const layer = useContext(FloatingLayerContext);
  const [owner] = useState(() => ({}));

  // Every render: the content (the matches) and the anchor's place change
  // as the tech types.
  useEffect(() => {
    layer?.show(owner, anchorRef.current, children);
  });
  useEffect(() => () => layer?.hide(owner), [layer, owner]);

  return layer ? null : <>{children}</>;
}

/** A ScrollView whose fields' suggestion lists float over its content (FloatUnder). */
export function FloatingLayerScrollView({ children, ...props }: ScrollViewProps) {
  const { floatingLayer, contentRef, floatingView } = useFloatingLayer();
  return (
    <FloatingLayerContext.Provider value={floatingLayer}>
      <ScrollView {...props} innerViewRef={contentRef}>
        {children}
        {floatingView}
      </ScrollView>
    </FloatingLayerContext.Provider>
  );
}
