const P: Record<string, string> = {
  find: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.4 15.4 20 20',
  book: 'M4 5.5c3-1.3 5.600-1 8 .7 2.400-1.700 5-2 8-.7v13c-3-1.200-5.600-1-8 .7-2.400-1.700-5-1.900-8-.7zM12 6.200v13',
  clock: 'M12 3.5a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17M12 7.500V12l3 2',
  code: 'M8.500 7 3.500 12l5 5M15.500 7l5 5-5 5',
  tour: 'M4 7h11v10H4zM15 10.500l5-3v9l-5-3',
  globe: 'M12 3.500 21 8.500 12 13.500 3 8.500zM3 8.500V14l9 5 9-5V8.500M12 13.500V19',
  soundOn: 'M4 9.500h3.500L12 5.500v13l-4.500-4H4zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11',
  soundOff: 'M4 9.500h3.500L12 5.500v13l-4.500-4H4zM16 9.500l5 5M21 9.500l-5 5',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.700v4.600M9 14.700v4.600',
  ambient: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  camera: 'M4 7.500h4L9.500 5h5L16 7.500h4V19H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'M6 6l12 12M18 6 6 18',
  left: 'M9 5 4 9l5 4M4 9h9a6 6 0 0 1 0 12h-3', right: 'M15 5l5 4-5 4M20 9h-9a6 6 0 0 0 0 12h3',
  share: 'M12 15V4M8 7.500 12 3.500l4 4M5 12v8h14v-8', card: 'M3.500 6h17v12h-17zM6.500 14.500h4M8.500 9a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3M13.500 10h4M13.500 13.500h4',
  follow: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', hide: 'M4 4l16 16M9.500 5.600C15.500 4 19.500 8.500 21 12c-.5 1.100-1.300 2.400-2.400 3.500M6 7.800C4.500 9 3.500 10.700 3 12c1.700 4 6 8.200 11.500 6.600',
};
export function Icon({ name }: { name: keyof typeof P | string }) { return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name]} /></svg>; }
