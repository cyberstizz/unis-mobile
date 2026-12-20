// src/hooks/useScrollToTop.ts — tapping the bottom-bar tab you're already on
// scrolls that screen back to the top (web: ScrollToTop + the tab re-tap).
//
//   const scrollRef = useScrollToTop('Feed');
//   <ScrollView ref={scrollRef}> … or <FlatList ref={scrollRef}> …
//
// BottomBar sends the app event 'scroll-to-top' with { route }; only the
// screen whose route matches answers.
import { useEffect, useRef } from 'react';
import { onAppEvent } from '../utils/appEvents';

export default function useScrollToTop<T = any>(route: string) {
  const ref = useRef<T>(null);
  useEffect(() => onAppEvent('scroll-to-top', (detail: any) => {
    if (detail?.route && detail.route !== route) return;
    const node: any = ref.current;
    if (!node) return;
    if (typeof node.scrollToOffset === 'function') node.scrollToOffset({ offset: 0, animated: true });
    else if (typeof node.scrollTo === 'function') node.scrollTo({ y: 0, animated: true });
  }), [route]);
  return ref;
}
