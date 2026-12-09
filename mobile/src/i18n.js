/**
 * Textes de l'application (fr / en / ar) et formatage selon la langue.
 * Langue par défaut : celle du téléphone.
 */
export const LANGUAGES = {
  fr: { label: 'FR', dir: 'ltr', locale: 'fr-FR' },
  en: { label: 'EN', dir: 'ltr', locale: 'en-GB' },
  ar: { label: 'ع', dir: 'rtl', locale: 'ar-TN' },
};

export const TEXTS = {
  fr: {
    appName: 'Ma recharge',
    status: {
      waiting: 'En attente du véhicule',
      charging: 'Recharge en cours',
      completed: 'Recharge terminée',
      expired: 'Recharge annulée',
      ended: 'Session terminée',
    },
    waitingText: 'Branchez le câble : la recharge démarre automatiquement.',
    expiredText: 'Le véhicule n’a pas été branché à temps.',
    endReasons: {
      target: 'Le niveau souhaité est atteint.',
      vehicle: 'Le véhicule a terminé sa recharge.',
      stopped: 'La recharge a été arrêtée sur la borne.',
      fault: 'La recharge a été interrompue par un défaut de la borne.',
    },
    unplug: 'Vous pouvez débrancher votre véhicule.',
    endedText: 'La borne a été libérée. Scannez un nouveau QR code pour suivre votre prochaine recharge.',
    target: 'Objectif {soc} %',
    remaining: 'Temps restant',
    endAt: 'Fin vers {time}',
    power: 'Puissance',
    energy: 'Énergie',
    current: 'Courant',
    elapsed: 'Durée',
    lastSummary: 'Dernière recharge',
    offline: 'Borne injoignable — nouvelle tentative…',
    updated: 'Mis à jour à {time}',
    notifyOn: 'Me prévenir à la fin',
    notifyActive: 'Notification activée',
    notifyDenied: 'Notifications bloquées dans le navigateur',
    notifyTitle: 'Recharge terminée',
    notifyBody: '{name} : batterie à {soc} %.',
    install: 'Ajoutez l’application à l’écran d’accueil pour la retrouver facilement.',
    installBtn: 'Installer',
    welcomeTitle: 'Suivez votre recharge',
    welcomeText: 'Au démarrage de la recharge, touchez « Suivre sur mon téléphone » sur l’écran de la borne, puis scannez le QR code avec l’appareil photo.',
    welcomeTextApp: 'Au démarrage de la recharge, touchez « Suivre sur mon téléphone » sur l’écran de la borne, puis scannez le QR code avec cette application.',
    scan: 'Scanner le QR code',
    pasteInstead: 'Coller le lien à la place',
    pastePlaceholder: 'https://…/m/#t=…',
    badLink: 'Ce code ne vient pas d’une borne EMIS.',
    scannerInstalling: 'Préparation du scanner… réessayez dans quelques secondes.',
    scannerError: 'Scanner indisponible : collez le lien à la place.',
    notifyEstimated: '{name} : la batterie devrait avoir atteint {soc} %.',
    welcomeTextApp: 'When charging starts, tap “Follow on my phone” on the station screen, then scan the QR code with this app.',
    scan: 'Scan the QR code',
    pasteInstead: 'Paste the link instead',
    pastePlaceholder: 'https://…/m/#t=…',
    badLink: 'This code does not come from an EMIS station.',
    scannerInstalling: 'Preparing the scanner… try again in a few seconds.',
    scannerError: 'Scanner unavailable: paste the link instead.',
    notifyEstimated: '{name}: the battery should have reached {soc} %.',
    welcomeTextApp: 'عند بدء الشحن، اضغط على «المتابعة على هاتفي» في شاشة المحطة، ثم امسح رمز QR بهذا التطبيق.',
    scan: 'مسح رمز QR',
    pasteInstead: 'لصق الرابط بدلًا من ذلك',
    pastePlaceholder: 'https://…/m/#t=…',
    badLink: 'هذا الرمز ليس من محطة EMIS.',
    scannerInstalling: 'جارٍ تجهيز الماسح… أعد المحاولة بعد ثوانٍ.',
    scannerError: 'الماسح غير متاح: الصق الرابط بدلًا من ذلك.',
    notifyEstimated: '{name}: يُفترض أن البطارية بلغت {soc} %.',
    getApp: 'Application Android : notification de fin même téléphone verrouillé.',
    getAppBtn: 'Télécharger',
    getApp: 'Android app: get notified when done, even with the phone locked.',
    getAppBtn: 'Download',
    getApp: 'تطبيق أندرويد: إشعار عند الانتهاء حتى والهاتف مقفل.',
    getAppBtn: 'تحميل',
    forget: 'Oublier cette session',
  },
  en: {
    appName: 'My charge',
    status: {
      waiting: 'Waiting for the vehicle',
      charging: 'Charging',
      completed: 'Charging complete',
      expired: 'Charging cancelled',
      ended: 'Session ended',
    },
    waitingText: 'Plug in the cable: charging starts automatically.',
    expiredText: 'The vehicle was not plugged in in time.',
    endReasons: {
      target: 'The requested level has been reached.',
      vehicle: 'The vehicle has finished charging.',
      stopped: 'Charging was stopped at the station.',
      fault: 'Charging was interrupted by a station fault.',
    },
    unplug: 'You can unplug your vehicle.',
    endedText: 'The station has been released. Scan a new QR code to follow your next charge.',
    target: 'Target {soc} %',
    remaining: 'Time remaining',
    endAt: 'Done around {time}',
    power: 'Power',
    energy: 'Energy',
    current: 'Current',
    elapsed: 'Duration',
    lastSummary: 'Last charge',
    offline: 'Station unreachable — retrying…',
    updated: 'Updated at {time}',
    notifyOn: 'Notify me when done',
    notifyActive: 'Notification enabled',
    notifyDenied: 'Notifications are blocked in the browser',
    notifyTitle: 'Charging complete',
    notifyBody: '{name}: battery at {soc} %.',
    install: 'Add the app to your home screen to find it easily.',
    installBtn: 'Install',
    welcomeTitle: 'Follow your charge',
    welcomeText: 'When charging starts, tap “Follow on my phone” on the station screen, then scan the QR code with your camera.',
    forget: 'Forget this session',
  },
  ar: {
    appName: 'شحني',
    status: {
      waiting: 'في انتظار السيارة',
      charging: 'الشحن جارٍ',
      completed: 'اكتمل الشحن',
      expired: 'تم إلغاء الشحن',
      ended: 'انتهت الجلسة',
    },
    waitingText: 'قم بتوصيل الكابل: يبدأ الشحن تلقائيًا.',
    expiredText: 'لم يتم توصيل السيارة في الوقت المحدد.',
    endReasons: {
      target: 'تم بلوغ المستوى المطلوب.',
      vehicle: 'أنهت السيارة الشحن.',
      stopped: 'تم إيقاف الشحن من المحطة.',
      fault: 'توقّف الشحن بسبب عطل في المحطة.',
    },
    unplug: 'يمكنك فصل سيارتك.',
    endedText: 'تم تحرير المحطة. امسح رمز QR جديدًا لمتابعة الشحن القادم.',
    target: 'الهدف {soc} %',
    remaining: 'الوقت المتبقي',
    endAt: 'الانتهاء حوالي {time}',
    power: 'القدرة',
    energy: 'الطاقة',
    current: 'التيار',
    elapsed: 'المدة',
    lastSummary: 'آخر شحن',
    offline: 'تعذر الاتصال بالمحطة — إعادة المحاولة…',
    updated: 'آخر تحديث {time}',
    notifyOn: 'أعلمني عند الانتهاء',
    notifyActive: 'تم تفعيل الإشعار',
    notifyDenied: 'الإشعارات محظورة في المتصفح',
    notifyTitle: 'اكتمل الشحن',
    notifyBody: '{name}: البطارية {soc} %.',
    install: 'أضف التطبيق إلى الشاشة الرئيسية للعثور عليه بسهولة.',
    installBtn: 'تثبيت',
    welcomeTitle: 'تابع شحن سيارتك',
    welcomeText: 'عند بدء الشحن، اضغط على «المتابعة على هاتفي» في شاشة المحطة، ثم امسح رمز QR بالكاميرا.',
    forget: 'نسيان هذه الجلسة',
  },
};

export function detectLanguage() {
  const code = (navigator.language ?? 'fr').slice(0, 2);
  return code in LANGUAGES ? code : 'fr';
}

/** Fonctions de traduction et de formatage pour une langue. */
export function makeI18n(lang) {
  const { locale } = LANGUAGES[lang];
  const lookup = (obj, key) => key.split('.').reduce((o, k) => o?.[k], obj);
  const t = (key, params = {}) => {
    const text = lookup(TEXTS[lang], key) ?? lookup(TEXTS.fr, key) ?? key;
    return text.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
  };
  const number = (x, digits = 1) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(x);
  const time = (date) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  const duration = (hours) => {
    const total = Math.max(0, Math.round(hours * 60));
    const h = Math.floor(total / 60);
    const m = total % 60;
    const [uh, um] = lang === 'ar' ? ['س', 'د'] : ['h', 'min'];
    if (h === 0) return `${m} ${um}`;
    return m === 0 ? `${h} ${uh}` : `${h} ${uh} ${String(m).padStart(2, '0')}`;
  };
  return { t, number, time, duration, lang };
}
