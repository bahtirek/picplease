/**
 * Every string on the page, from docs/mobile/ui-wording.md (the "Web helper" and "Web traveler"
 * rows: the design's texts, owner decisions 13, 20 and 22 in docs/web/plan.md). The traveler's
 * receiving rows come with slice A5.
 */

function photos(n: number): string {
  return n === 1 ? '1 photo' : `${String(n)} photos`;
}

/** Used by both flows. */
export const sharedText = {
  brand: 'PicPlease',
} as const;

export const helperText = {
  privacy: 'Privacy',

  opening: {
    title: 'Opening…',
    body: 'Checking the code. This only takes a moment.',
  },

  intro: {
    title: 'You’re taking a photo for someone',
    body: 'This page uses your camera to take photos for the person who asked. Photos won’t be saved on your phone.',
    steps: [
      'Take a few photos',
      'They go straight to their phone',
      'Tap Finish when you’re done',
    ] as const,
    openCamera: 'Open camera',
  },

  /** iPhone only: the camera app asks to confirm each shot. */
  usePhotoBefore: 'After each shot, tap ',
  usePhoto: '“Use Photo”',

  shooting: {
    title: 'Nice shots!',
    takeAnother: 'Take another',
    finish: 'Finish',
    sent: (n: number) => `${String(n)} sent`,
    sending: (n: number) => `${String(n)} sending`,
    waiting: (n: number) => `${String(n)} waiting`,
    failed: (n: number) => `${String(n)} didn’t send`,
    offline: 'You’re offline. Photos will send when you’re back online.',
    offlineHint: 'You can keep taking photos. They’ll wait here.',
    keepOpen: 'Keep this page open until your photos are sent.',
    fullStrong: (n: number) => `${photos(n)} are sending.`,
    fullRest: ' You can take another in a moment.',
    failedStrong: (n: number) => `${photos(n)} didn’t send.`,
    failedRest: ' Check your connection and try again.',
    retry: 'Retry',
  },

  tile: {
    sent: (n: number) => `Photo ${String(n)}, sent`,
    sending: (n: number) => `Photo ${String(n)}, sending`,
    waiting: (n: number) => `Photo ${String(n)}, waiting`,
    failed: (n: number) => `Photo ${String(n)}, didn’t send`,
  },

  thanks: {
    title: 'All sent!',
    body: 'Thanks for helping',
    promoTitle: 'Traveling soon?',
    promoBody: 'Get your photos taken the same way.',
  },

  /** The small promo card on the dead ends. */
  promoStrong: 'Traveling soon?',
  promoRest: ' Get your own photos taken the same way.',
  tryPicPlease: 'Try PicPlease',

  codeInvalid: {
    title: 'This code doesn’t work',
    body: 'It may have expired or been cancelled. Ask the person to show you a new QR code, then scan it with your camera app.',
  },
  codeUsed: {
    title: 'Someone else is already helping',
    body: 'Another phone scanned this code first. Only one person can send photos for each code, so there’s nothing for you to do. Thanks anyway!',
  },
  unreachable: {
    title: 'Can’t connect',
    body: 'We couldn’t check the code. Make sure you’re online, then try again.',
    tryAgain: 'Try again',
  },
  ended: {
    title: 'The session has ended',
    body: 'The person stopped it, or it closed after 2 minutes without photos.',
    /** Left out when no photo arrived. */
    reached: (n: number) => `${photos(n)} reached their phone.`,
    rest: 'Nothing is saved on yours.',
  },

  photoRejected: {
    title: 'Take a new photo',
    body: 'This photo is from your gallery. Only photos taken just now can be sent.',
  },
  photoUnreadable: {
    title: 'This photo can’t be sent',
    body: 'It couldn’t be opened on this phone. Please take it again.',
  },
  sheetOpenCamera: 'Open camera',
  sheetCancel: 'Cancel',

  finishPending: {
    title: 'Photos still sending',
    body: 'A few photos are still uploading. Please wait until the upload completes.',
    left: (n: number) => `${photos(n)} left`,
    progress: (sent: number, total: number) => `${String(sent)} of ${String(total)}`,
    progressLabel: 'Photos sent',
    wait: 'Wait',
    finishAnyway: 'Finish anyway',
    note: 'If you finish now, photos that already started will still arrive.',
  },
  finishFailed: {
    title: 'Some photos didn’t send',
    body: (n: number) =>
      `${photos(n)} didn’t send. If you finish now, ${n === 1 ? 'it' : 'they'} won’t be sent.`,
    retry: 'Retry',
    finishAnyway: 'Finish anyway',
  },
} as const;

export const travelerText = {
  home: {
    title: 'Let a stranger take your photo with their phone.',
    privacy: 'No account · Nothing stays on their phone',
    stepsLabel: 'How it works',
    steps: [
      '1. Show your QR code',
      '2. They take the shot',
      '3. Photos land on your phone',
    ] as const,
    ask: 'Ask someone nearby',
    creating: 'Creating…',
    tryAgain: 'Try again',
    getApp: 'Get the app for auto-save to Photos',
    appStore: 'App Store',
    googlePlay: 'Google Play',
    /** Android with the app installed (traveler-state-open-app). */
    appInstalled: 'PicPlease is on this phone.',
    appInstalledBody: ' Photos save straight to your gallery.',
    openApp: 'Open the app',
  },

  createFailed: {
    strong: 'Couldn’t start.',
    connection: ' Check your connection and try again.',
    rateLimited: ' Too many tries. Wait a minute and try again.',
  },

  qr: {
    cancel: 'Cancel',
    title: 'Show this to someone',
    body: 'Ask them to scan it with their phone camera. No app needed.',
    codeLabel: 'QR code to join your photo session',
    expiresIn: (left: string) => `Expires in ${left}`,
    waiting: 'Waiting for someone to scan…',
    reconnecting: 'Reconnecting…',
  },

  nobodyScanned: {
    expired: 'Expired',
    title: 'Nobody scanned',
    body: 'The code expired after 5 minutes. Make a fresh one and try again.',
    status: 'This code no longer works',
    tryAgain: 'Try again',
  },

  cancelSheet: {
    title: 'Cancel this QR code?',
    body: 'No one has scanned it yet. You can make a new one anytime.',
    keep: 'Keep showing',
    cancel: 'Cancel QR code',
  },

  connected: {
    title: 'Connected!',
    taking: 'Still taking photos…',
    hint: 'Photos appear here as soon as they’re taken.',
  },

  receiving: {
    done: 'Done',
    title: (n: number) => (n === 1 ? '1 photo received' : `${String(n)} photos received`),
    taking: 'Still taking photos…',
    /** Not in the design (owner approved 2026-12-28): the helper finished, photos may be unsaved. */
    helperDone: 'Your helper is done',
    hintSaveToFinish: 'Save your photos to finish.',
    reconnecting: 'Reconnecting… new photos will catch up',
    /** Not in the design (owner approved 2026-12-26): after Stop, until the session closes. */
    stopped: 'Session stopped',
    notSavedChip: (saved: number, unsaved: number) =>
      `${String(saved)} saved · ${String(unsaved)} not saved yet`,
    notSavedStrong: 'Not saved yet.',
    notSavedBody: ' The save was cancelled or didn’t finish.',
    /** iPhone and iPad share sheet. */
    hintSaveImagesBefore: 'In the next menu, tap ',
    hintSaveImages: 'Save Images',
    /** Not in the design (owner approved 2026-12-26): another share sheet (Android), and the download fallback. */
    hintShare: 'In the next menu, choose where to save them.',
    hintDownload: 'The photos download to your phone.',
    saveAll: 'Save all to Photos',
    saveCount: (n: number) => (n === 1 ? 'Save 1 photo' : `Save ${String(n)} photos`),
    arriving: 'Arriving',
    tile: {
      arriving: 'Photo arriving',
      ready: (n: number) => `Photo ${String(n)}`,
      notSaved: (n: number) => `Photo ${String(n)}, not saved yet`,
      saved: (n: number) => `Photo ${String(n)}, saved`,
      /** Not in the design (owner approved 2026-12-29): a tap opens the photo big (screen readers). */
      open: (n: number) => `Open photo ${String(n)}`,
    },
    /** Not in the design (owner approved 2026-12-29): one photo big, Save on a photo not saved yet. */
    viewer: {
      label: (n: number, total: number) => `Photo ${String(n)} of ${String(total)}`,
      close: 'Close',
      save: 'Save photo',
      /** Owner approved 2026-12-30: Delete instead of Save, after the question. */
      delete: 'Delete',
      deleteTitle: 'Delete this photo?',
      deleteBody: 'It will be removed for good and won’t be saved.',
      deleteCancel: 'Cancel',
    },
  },

  stopSheet: {
    arrivingTitle: 'Photos are still arriving',
    arrivingBody: (n: number | null) =>
      n === null
        ? 'Photos may still be on their way. If you stop now, they won’t reach you.'
        : n === 1
          ? '1 photo is on its way. If you stop now, it won’t reach you.'
          : `${String(n)} photos are on their way. If you stop now, they won’t reach you.`,
    arrivingLeft: (n: number) => (n === 1 ? '1 photo arriving' : `${String(n)} photos arriving`),
    arrivingCount: (received: number, total: number) => `${String(received)} of ${String(total)}`,
    progressLabel: 'Photos sent',
    takingTitle: 'Stop the session?',
    takingBody: (received: number) =>
      received === 0
        ? 'Your helper may still be taking photos. You haven’t received any yet.'
        : received === 1
          ? 'Your helper may still be taking photos. The photo you’ve received will stay here.'
          : `Your helper may still be taking photos. The ${String(received)} photos you’ve received will stay here.`,
    keep: 'Keep waiting',
    stop: 'Stop session',
  },

  summary: {
    title: (n: number) =>
      n === 0 ? 'No photos received' : n === 1 ? '1 photo saved' : `${String(n)} photos saved`,
    allSaved: 'All saved to your gallery',
    closed: 'The session is closed. Nothing is left on the helper’s phone.',
    done: 'Done',
    askForMore: 'Ask for more',
  },
} as const;
