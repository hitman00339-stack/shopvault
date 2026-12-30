import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react';

export type ReferralLang = 'en' | 'hi';

export const REFERRAL_LANG_STORAGE_KEY = 'sv_referral_lang';

export interface ReferralDictionary {
  chrome: {
    brandLabel: string;
    navCampaign: string;
    navRewards: string;
    navDashboard: string;
    navRules: string;
    joinNow: string;
    participateNow: string;
    langEnglish: string;
    langHindi: string;
    langSwitchLabel: string;
    footerDisclosure: string;
    termsPrivacy: string;
    shopvaultHome: string;
    stepsAriaLabel: string;
    step1: string;
    step2: string;
    step3: string;
    step4: string;
  };
  landing: {
    loadErrorTitle: string;
    loadErrorDesc: string;
    retry: string;
    emptyTitle: string;
    emptyDesc: string;
    goDashboard: string;
    trustChipNoOtp: string;
    heroTitle: string;
    heroSubtitleOneLine: string;
    newMemberBtn: string;
    returningBtn: string;
    targetBadge: string;
    participateCta: string;
    openChannel: string;
    reqReferrals: string;
    retentionReview: string;
    manualApproval: string;
    howItWorks: string;
    how1Title: string;
    how1Desc: string;
    how2Title: string;
    how2Desc: string;
    how3Title: string;
    how3Desc: string;
    how4Title: string;
    how4Desc: string;
    rewardShowcase: string;
    viewAllRewards: string;
    stockLabel: string;
    aboutPrefix: string;
    faqTitle: string;
    readyTitle: string;
    readyDesc: string;
    supportPrefix: string;
    readRules: string;
    newMemberCta: string;
  };
  register: {
    smsBadge: string;
    loginSmsBadge: string;
    joinTitle: string;
    welcomeBackTitle: string;
    joinSubtitle: string;
    loginSubtitle: string;
    newMemberBtn: string;
    returningBtn: string;
    inviteAttached: string;
    fullNameLabel: string;
    fullNamePlaceholder: string;
    fullNameHelper: string;
    mobileLabel: string;
    mobilePlaceholder: string;
    whatsappHelper: string;
    loginHelper: string;
    wakingUpBanner: string;
    consentPrefix: string;
    consentLink: string;
    consentSuffix: string;
    sendOtpBtn: string;
    sendingOtpBtn: string;
    otpHeading: string;
    otpSentTo: string;
    otpAriaGroup: string;
    otpDigitLabel: string;
    devCodePrefix: string;
    verifyContinueBtn: string;
    verifyingBtn: string;
    editNumberBtn: string;
    resendIn: string;
    resendBtn: string;
    verifiedTitle: string;
    openingDashboard: string;
    toastOtpSent: string;
    toastVerified: string;
    errName: string;
    errMobile: string;
    errConsent: string;
    errOtpSend: string;
    errOtpDigits: string;
    errVerifyFailed: string;
  };
  dashboard: {
    signInTitle: string;
    signInDesc: string;
    signInCta: string;
    loadErrorTitle: string;
    loadErrorDesc: string;
    retry: string;
    badge: string;
    greeting: string;
    phoneLabel: string;
    signOut: string;
    verifiedChip: string;
    pendingWaChip: string;
    eligibleLabel: string;
    instantVerifyCaption: string;
    verifyTwoStepsTitle: string;
    stepALabel: string;
    joinChannelCta: string;
    stepBLabel: string;
    sendOnWhatsapp: string;
    sameNumberHelper: string;
    sentOnWhatsappToast: string;
    rewardLockedLine: string;
    rewardUnlockedTitle: string;
    rewardUnlockedDesc: string;
    eligibleHeading: string;
    moreToGo: string;
    targetReached: string;
    progressAria: string;
    progressNote: string;
    linkTitle: string;
    codeLabel: string;
    generatingLink: string;
    shareWhatsapp: string;
    nativeShare: string;
    copyLink: string;
    copied: string;
    copiedLink: string;
    copiedCode: string;
    copiedShareMsg: string;
    copyFailed: string;
    joinStepRecorded: string;
    joinStepFailed: string;
    waTitle: string;
    statusContactVerified: string;
    statusJoinPending: string;
    statusActionRequired: string;
    waDisclosure: string;
    joinChannelBtn: string;
    iClickedJoin: string;
    uniqueCodeLabel: string;
    expiresPrefix: string;
    sendCodeWhatsapp: string;
    waNotConfigured: string;
    copyCode: string;
    webhookManualNote: string;
    contactVerifiedOn: string;
    statVisits: string;
    statRegistrations: string;
    statOtpVerified: string;
    statContactVerified: string;
    statJoinClaims: string;
    statPending: string;
    statEligible: string;
    statRejected: string;
    myReferralsTitle: string;
    noReferralsTitle: string;
    noReferralsDesc: string;
    colParticipant: string;
    colPhone: string;
    colStatus: string;
    colNote: string;
    colDate: string;
    rewardStatusTitle: string;
    rewardStatusDesc: string;
    viewRewards: string;
  };
  rewards: {
    badge: string;
    title: string;
    subtitleSignedIn: string;
    subtitleSignedOut: string;
    emptyTitle: string;
    emptyDesc: string;
    backToCampaign: string;
    goalMet: string;
    eligibleRequired: string;
    stockLabel: string;
    claimsTitle: string;
    courierLabel: string;
    trackingLabel: string;
    trackPackage: string;
    participateNow: string;
  };
  terms: {
    badge: string;
    title: string;
    subtitle: string;
    smsTitle: string;
    smsBody: string;
    waTitle: string;
    waBody: string;
    rulesTitle: string;
    rulesFallback: string;
    privacyTitle: string;
    privacyFallback: string;
    supportTitle: string;
  };
  capture: {
    validating: string;
    codeLabel: string;
    inviteRecorded: string;
    invitedBy: string;
    readyDesc: string;
    continueBtn: string;
    unavailableTitle: string;
    missingCode: string;
    invalidCode: string;
    viewCampaign: string;
  };
}

export const REFERRAL_DICTIONARIES: Record<ReferralLang, ReferralDictionary> = {
  en: {
    chrome: {
      brandLabel: 'Referrals',
      navCampaign: 'Campaign',
      navRewards: 'Rewards',
      navDashboard: 'Dashboard',
      navRules: 'Rules',
      joinNow: 'Join Now',
      participateNow: 'Participate Now',
      langEnglish: 'EN',
      langHindi: 'हिंदी',
      langSwitchLabel: 'Switch language',
      footerDisclosure:
        'Disclosure: WhatsApp Channels do not provide a public API for automated membership checks — Contact Verified confirms your unique code message from your registered WhatsApp number. Verified referrals count immediately toward your target.',
      termsPrivacy: 'Terms & Privacy',
      shopvaultHome: 'ShopVault Home',
      stepsAriaLabel: 'Referral journey steps',
      step1: 'Enter name & number',
      step2: 'Join channel + send JOIN code',
      step3: 'Share your link',
      step4: 'Win reward',
    },
    landing: {
      loadErrorTitle: 'Could not load referral campaign',
      loadErrorDesc: 'Check your connection and try again.',
      retry: 'Retry',
      emptyTitle: 'No active referral campaign right now',
      emptyDesc: 'Check back soon once the administrator launches the next WhatsApp referral campaign.',
      goDashboard: 'Go to Dashboard',
      trustChipNoOtp: 'No OTP needed • Verify on WhatsApp',
      heroTitle: 'Join Referral Campaign',
      heroSubtitleOneLine: 'Invite {count} friends on WhatsApp — instant verification — win rewards',
      newMemberBtn: 'New Member — Start Now',
      returningBtn: 'Returning Sign In',
      targetBadge: 'TARGET: {count} ELIGIBLE REFERRALS',
      participateCta: 'Participate Now',
      openChannel: 'Open WhatsApp Channel',
      reqReferrals: '{count} eligible referrals required',
      retentionReview: 'Instant counting on verification',
      manualApproval: 'Physical reward dispatch reviewed by admin',
      howItWorks: 'How it works',
      how1Title: 'Register with WhatsApp Number',
      how1Desc: 'No OTP needed — enter your full name and WhatsApp number to unlock your personal link.',
      how2Title: 'Join Channel & Send Code',
      how2Desc: 'Follow the WhatsApp Channel and send your unique code (e.g. JOIN QTR-82941) so we mark Contact Verified.',
      how3Title: 'Invite Genuine Friends',
      how3Desc: 'Share your personal link. Friend registers -> sends JOIN <CODE> from WhatsApp -> instantly counted toward your {count} goal.',
      how4Title: 'Instant Count & Unlock Reward',
      how4Desc: 'Verified referrals count immediately toward your target. Once you reach the goal, your reward unlocks right away.',
      rewardShowcase: 'Reward Showcase',
      viewAllRewards: 'View all rewards',
      stockLabel: 'Stock: {stock}',
      aboutPrefix: 'About',
      faqTitle: 'Frequently Asked Questions',
      readyTitle: 'Ready to start inviting?',
      readyDesc: 'Duplicate phone numbers and self-referrals are blocked automatically.',
      supportPrefix: 'Support:',
      readRules: 'Read Rules',
      newMemberCta: 'New Member — Start Now',
    },
    register: {
      smsBadge: 'No OTP needed — enter name & WhatsApp number',
      loginSmsBadge: 'SMS OTP verification for Returning Sign In',
      joinTitle: 'Join Referral Campaign',
      welcomeBackTitle: 'Welcome Back',
      joinSubtitle: 'Enter your full name and WhatsApp number to get your personal link instantly.',
      loginSubtitle: 'Sign in with your registered mobile number via SMS OTP.',
      newMemberBtn: 'New Member — Start Now',
      returningBtn: 'Returning Sign In',
      inviteAttached: 'Referral invite attached:',
      fullNameLabel: 'Full Name',
      fullNamePlaceholder: 'Your full name',
      fullNameHelper: 'Use the same name you have on WhatsApp.',
      mobileLabel: 'Mobile Number (10-digit Indian)',
      mobilePlaceholder: '9876543210',
      whatsappHelper: 'Active WhatsApp number — no OTP required to register.',
      loginHelper: 'An SMS OTP will be sent to this registered number.',
      wakingUpBanner: 'Server is waking up — retrying automatically…',
      consentPrefix: 'I agree to the',
      consentLink: 'campaign rules and privacy notice',
      consentSuffix: ', including anti-fraud rules for duplicate and self-referred numbers.',
      sendOtpBtn: 'Send Verification Code',
      sendingOtpBtn: 'Sending SMS OTP…',
      otpHeading: 'Enter 6-digit SMS OTP',
      otpSentTo: 'Sent to {phone}',
      otpAriaGroup: '6-digit SMS OTP',
      otpDigitLabel: 'OTP digit {num}',
      devCodePrefix: 'Dev-only test code:',
      verifyContinueBtn: 'Verify & Continue',
      verifyingBtn: 'Verifying…',
      editNumberBtn: 'Edit number',
      resendIn: 'Resend in {sec}s',
      resendBtn: 'Resend SMS OTP',
      verifiedTitle: 'Mobile Verified',
      openingDashboard: 'Opening your Referral Dashboard…',
      toastOtpSent: 'SMS OTP sent to your mobile number.',
      toastVerified: 'Mobile verified! Welcome to the referral campaign.',
      errName: 'Please enter your full name.',
      errMobile: 'Please enter a valid WhatsApp number (10-digit Indian or E.164 like +63...).',
      errConsent: 'Please accept the campaign rules and privacy notice.',
      errOtpSend: 'Unable to send SMS OTP right now. Please try again.',
      errOtpDigits: 'Enter all 6 digits of your SMS OTP.',
      errVerifyFailed: 'Verification failed.',
    },
    dashboard: {
      signInTitle: 'Sign in to view your referral dashboard',
      signInDesc: 'Register or sign in with your mobile number to get your personal referral link and track your progress.',
      signInCta: 'Participate / Sign In',
      loadErrorTitle: 'Could not load dashboard',
      loadErrorDesc: 'Please refresh or try again shortly.',
      retry: 'Retry',
      badge: 'Participant Dashboard',
      greeting: 'Hi, {name}',
      phoneLabel: 'Phone ••••••{last4}',
      signOut: 'Sign out',
      verifiedChip: 'Verified',
      pendingWaChip: 'Pending WhatsApp verification',
      eligibleLabel: 'Eligible Referrals',
      instantVerifyCaption: 'Every verified friend counts instantly',
      verifyTwoStepsTitle: 'Verify on WhatsApp (2 steps)',
      stepALabel: 'Step A',
      joinChannelCta: 'Join WhatsApp Channel',
      stepBLabel: 'Step B — Your JOIN Code',
      sendOnWhatsapp: 'Send on WhatsApp',
      sameNumberHelper: 'Send this exact code from the SAME WhatsApp number you registered with.',
      sentOnWhatsappToast: 'Code copied — send it on WhatsApp!',
      rewardLockedLine: '{count} more verified referrals to unlock your reward',
      rewardUnlockedTitle: 'Reward Unlocked!',
      rewardUnlockedDesc: 'Congratulations — you reached your referral goal. Check delivery updates in Rewards.',
      eligibleHeading: '{eligible} / {target} Eligible Referrals',
      moreToGo: '{count} more to go',
      targetReached: 'Target reached',
      progressAria: 'Referral eligibility progress',
      progressNote: 'Verified referrals count immediately toward your target. Rejected, duplicate, self-referred, and unverified referrals do not count.',
      linkTitle: 'Your Personal Referral Link',
      codeLabel: 'Code: {code}',
      generatingLink: 'Generating link…',
      shareWhatsapp: 'Share on WhatsApp',
      nativeShare: 'Native Share',
      copyLink: 'Copy Link',
      copied: 'Copied!',
      copiedLink: 'Referral link copied!',
      copiedCode: 'Verification message copied!',
      copiedShareMsg: 'Share message copied!',
      copyFailed: 'Could not copy. Please copy manually.',
      joinStepRecorded: 'Channel join step recorded. Now send your unique verification code on WhatsApp.',
      joinStepFailed: 'Could not update join step.',
      waTitle: 'WhatsApp Verification Step',
      statusContactVerified: 'Contact Verified',
      statusJoinPending: 'Join Claimed — Code Pending',
      statusActionRequired: 'Action Required',
      waDisclosure:
        'This verifies that your unique code message was received from your registered WhatsApp number (Contact Verified). WhatsApp Channels do not provide a public API for automated membership checks.',
      joinChannelBtn: '1. Join WhatsApp Channel',
      iClickedJoin: 'I clicked Join',
      uniqueCodeLabel: '2. Your Unique Verification Code',
      expiresPrefix: 'Expires {date}',
      sendCodeWhatsapp: 'Send Verification Code',
      waNotConfigured: 'Admin has not configured the WhatsApp verification business number yet. Copy this code for manual review.',
      copyCode: 'Copy Code',
      webhookManualNote: 'Automatic webhook processing is not configured yet — once you send the code, an administrator can review and mark Contact Verified.',
      contactVerifiedOn: 'Contact Verified on {date}',
      statVisits: 'Link Visits',
      statRegistrations: 'Registrations',
      statOtpVerified: 'OTP Verified',
      statContactVerified: 'Contact Verified',
      statJoinClaims: 'Join Claims',
      statPending: 'Pending Review',
      statEligible: 'Eligible',
      statRejected: 'Rejected',
      myReferralsTitle: 'My Referrals',
      noReferralsTitle: 'No referrals recorded yet',
      noReferralsDesc: 'Share your personal link above to invite friends.',
      colParticipant: 'Participant',
      colPhone: 'Phone',
      colStatus: 'Status',
      colNote: 'Note',
      colDate: 'Date',
      rewardStatusTitle: 'Reward Status',
      rewardStatusDesc: 'Verified referrals count immediately toward your target. Admin handles physical reward dispatch once unlocked.',
      viewRewards: 'View Rewards',
    },
    rewards: {
      badge: 'Campaign Rewards',
      title: 'Unlock Exclusive Rewards',
      subtitleSignedIn: 'Your current eligible referrals: {count}. Verified referrals count immediately toward your target.',
      subtitleSignedOut: 'Complete verified referrals to unlock campaign rewards. Verified referrals count immediately.',
      emptyTitle: 'No rewards configured yet',
      emptyDesc: 'Rewards will appear here as soon as the administrator configures them for the active campaign.',
      backToCampaign: 'Back to Campaign',
      goalMet: 'Goal Met',
      eligibleRequired: '{count} Eligible Required',
      stockLabel: 'Stock: {stock}',
      claimsTitle: 'Your Reward Claims & Delivery',
      courierLabel: 'Courier: {name}',
      trackingLabel: 'Tracking: {num}',
      trackPackage: 'Track Package',
      participateNow: 'Participate Now',
    },
    terms: {
      badge: 'Transparent Rules',
      title: 'Campaign Rules & Privacy Notice',
      subtitle: 'No OTP needed to register on WhatsApp, SMS OTP for Returning Sign In, and honest Channel limits.',
      smsTitle: 'Instant Registration & Returning Sign-In',
      smsBody: 'New member registration requires only your full name and WhatsApp number — no OTP needed. Returning Sign In uses SMS OTP to keep existing accounts protected on new devices. Each normalized WhatsApp number may register only once per campaign.',
      waTitle: 'WhatsApp Verification Honesty Disclosure',
      waBody: 'WhatsApp Channels do not provide a public API to verify individual follower/member identity or join/leave events. Contact Verified confirms that your unique code message was received from your registered WhatsApp number. Once Contact Verified, each referral counts immediately toward your target with no waiting period.',
      rulesTitle: 'Campaign Rules & Eligibility',
      rulesFallback:
        '• Each normalized WhatsApp number may register and verify once per campaign.\n• Self-referrals and duplicate accounts are automatically blocked.\n• First valid completed registration owns referral attribution.\n• Each Contact Verified referral counts immediately toward your target.\n• Physical reward dispatch is processed by ShopVault admins once you unlock a reward.',
      privacyTitle: 'Privacy & Data Handling',
      privacyFallback:
        '• OTP codes, session tokens, and historical IP addresses are cryptographically hashed.\n• Device risk checks use a random pseudonymous identifier (no invasive canvas/audio fingerprinting).\n• Shared Wi-Fi or hostel devices are flagged for review only and never automatically rejected.\n• Other participants never see your full mobile number.',
      supportTitle: 'Support',
    },
    capture: {
      validating: 'Validating referral invite…',
      codeLabel: 'Code:',
      inviteRecorded: 'Invite Recorded',
      invitedBy: 'Invited by {name}',
      readyDesc: 'Your invite for {campaign} is ready. Enter your full name and WhatsApp number (no OTP needed) to activate your personal referral link.',
      continueBtn: 'Continue to Registration',
      unavailableTitle: 'Invite link unavailable',
      missingCode: 'Referral code is missing.',
      invalidCode: 'This referral link is invalid or inactive.',
      viewCampaign: 'View active campaign',
    },
  },
  hi: {
    chrome: {
      brandLabel: 'रेफ़रल',
      navCampaign: 'अभियान',
      navRewards: 'इनाम',
      navDashboard: 'डैशबोर्ड',
      navRules: 'नियम',
      joinNow: 'जुड़ें',
      participateNow: 'अभी भाग लें',
      langEnglish: 'EN',
      langHindi: 'हिंदी',
      langSwitchLabel: 'भाषा बदलें',
      footerDisclosure:
        'प्रकटीकरण: WhatsApp चैनल स्वचालित सदस्यता जांच के लिए सार्वजनिक API नहीं देते — "संपर्क सत्यापित" (Contact Verified) यह पुष्टि करता है कि आपका विशिष्ट कोड संदेश आपके पंजीकृत WhatsApp नंबर से प्राप्त हुआ है। सत्यापित रेफ़रल तुरंत आपके लक्ष्य में गिने जाते हैं।',
      termsPrivacy: 'नियम और गोपनीयता',
      shopvaultHome: 'ShopVault होम',
      stepsAriaLabel: 'रेफ़रल प्रक्रिया के चरण',
      step1: 'नाम और नंबर दर्ज करें',
      step2: 'चैनल जुड़ें + JOIN कोड भेजें',
      step3: 'अपना लिंक साझा करें',
      step4: 'इनाम जीतें',
    },
    landing: {
      loadErrorTitle: 'रेफ़रल अभियान लोड नहीं हो सका',
      loadErrorDesc: 'कृपया अपना इंटरनेट कनेक्शन जांचें और फिर से प्रयास करें।',
      retry: 'फिर प्रयास करें',
      emptyTitle: 'अभी कोई सक्रिय रेफ़रल अभियान नहीं है',
      emptyDesc: 'जैसे ही एडमिन अगला WhatsApp रेफ़रल अभियान शुरू करेंगे, वह यहाँ दिखाई देगा।',
      goDashboard: 'डैशबोर्ड पर जाएँ',
      trustChipNoOtp: 'OTP की ज़रूरत नहीं • WhatsApp पर सत्यापन',
      heroTitle: 'रेफ़रल अभियान से जुड़ें',
      heroSubtitleOneLine: 'WhatsApp पर {count} दोस्तों को जोड़ें — तुरंत सत्यापन — इनाम जीतें',
      newMemberBtn: 'नए सदस्य — अभी शुरू करें',
      returningBtn: 'पुराने सदस्य लॉगिन',
      targetBadge: 'लक्ष्य: {count} योग्य रेफ़रल',
      participateCta: 'अभी भाग लें',
      openChannel: 'WhatsApp चैनल खोलें',
      reqReferrals: '{count} योग्य रेफ़रल आवश्यक',
      retentionReview: 'सत्यापन पर तुरंत गिनती',
      manualApproval: 'इनाम भेजने का प्रबंधन एडमिन द्वारा',
      howItWorks: 'यह कैसे काम करता है',
      how1Title: 'WhatsApp नंबर से रजिस्टर करें',
      how1Desc: 'OTP की ज़रूरत नहीं — अपना पूरा नाम और WhatsApp नंबर डालकर तुरंत लिंक पाएँ।',
      how2Title: 'चैनल जुड़ें और कोड भेजें',
      how2Desc: 'WhatsApp चैनल से जुड़ें और अपना विशिष्ट कोड (जैसे JOIN QTR-82941) भेजें ताकि आपका संपर्क सत्यापित हो सके।',
      how3Title: 'वास्तविक दोस्तों को आमंत्रित करें',
      how3Desc: 'अपना व्यक्तिगत लिंक साझा करें। केवल पहली बार के वैध पंजीकरण ही आपके {count} के लक्ष्य में गिने जाएँगे।',
      how4Title: 'तुरंत गिनती और इनाम अनलॉक',
      how4Desc: 'सत्यापित रेफ़रल तुरंत आपके लक्ष्य में गिने जाते हैं। लक्ष्य पूरा होते ही आपका इनाम तुरंत अनलॉक हो जाता है।',
      rewardShowcase: 'इनाम झलक',
      viewAllRewards: 'सभी इनाम देखें',
      stockLabel: 'उपलब्ध स्टॉक: {stock}',
      aboutPrefix: 'विवरण:',
      faqTitle: 'अक्सर पूछे जाने वाले प्रश्न',
      readyTitle: 'आमंत्रित करना शुरू करने के लिए तैयार?',
      readyDesc: 'डुप्लिकेट मोबाइल नंबर और स्वयं के रेफ़रल अपने आप अवरुद्ध कर दिए जाते हैं।',
      supportPrefix: 'सहायता:',
      readRules: 'नियम पढ़ें',
      newMemberCta: 'नए सदस्य — अभी शुरू करें',
    },
    register: {
      smsBadge: 'OTP की ज़रूरत नहीं — नाम और WhatsApp नंबर दर्ज करें',
      loginSmsBadge: 'पुराने सदस्य लॉगिन के लिए SMS OTP सत्यापन',
      joinTitle: 'रेफ़रल अभियान से जुड़ें',
      welcomeBackTitle: 'वापस स्वागत है',
      joinSubtitle: 'अपना व्यक्तिगत रेफ़रल लिंक तुरंत पाने के लिए पूरा नाम और WhatsApp नंबर दर्ज करें।',
      loginSubtitle: 'अपने पंजीकृत मोबाइल नंबर पर SMS OTP से लॉगिन करें।',
      newMemberBtn: 'नए सदस्य — अभी शुरू करें',
      returningBtn: 'पुराने सदस्य लॉगिन',
      inviteAttached: 'रेफ़रल आमंत्रण जुड़ा है:',
      fullNameLabel: 'पूरा नाम',
      fullNamePlaceholder: 'अपना पूरा नाम लिखें',
      fullNameHelper: 'अपना पूरा नाम लिखें (जो WhatsApp पर उपयोग करते हैं)।',
      mobileLabel: 'मोबाइल नंबर (10 अंकों का भारतीय नंबर)',
      mobilePlaceholder: '9876543210',
      whatsappHelper: 'अपना चालू WhatsApp नंबर दर्ज करें — OTP की ज़रूरत नहीं।',
      loginHelper: 'डैशबोर्ड खोलने के लिए SMS OTP इसी नंबर पर भेजा जाएगा।',
      wakingUpBanner: 'सर्वर शुरू हो रहा है — स्वतः फिर प्रयास हो रहा है…',
      consentPrefix: 'मैं',
      consentLink: 'अभियान के नियमों और गोपनीयता सूचना',
      consentSuffix: ' से सहमत हूँ, जिसमें डुप्लिकेट और स्व-रेफ़रल रोकने के नियम शामिल हैं।',
      sendOtpBtn: 'सत्यापन कोड भेजें',
      sendingOtpBtn: 'SMS OTP भेजा जा रहा है…',
      otpHeading: '6 अंकों का SMS OTP दर्ज करें',
      otpSentTo: '{phone} पर भेजा गया',
      otpAriaGroup: '6 अंकों का SMS OTP',
      otpDigitLabel: 'OTP अंक {num}',
      devCodePrefix: 'केवल विकास परीक्षण कोड:',
      verifyContinueBtn: 'सत्यापित करें और आगे बढ़ें',
      verifyingBtn: 'सत्यापन हो रहा है…',
      editNumberBtn: 'नंबर बदलें',
      resendIn: '{sec} सेकंड में पुनः भेजें',
      resendBtn: 'SMS OTP पुनः भेजें',
      verifiedTitle: 'मोबाइल सत्यापित हुआ',
      openingDashboard: 'आपका रेफ़रल डैशबोर्ड खुल रहा है…',
      toastOtpSent: 'आपके मोबाइल नंबर पर SMS OTP भेज दिया गया है।',
      toastVerified: 'मोबाइल सत्यापित! रेफ़रल अभियान में आपका स्वागत है।',
      errName: 'कृपया अपना पूरा नाम दर्ज करें।',
      errMobile: 'कृपया 10 अंकों का सही भारतीय मोबाइल नंबर दर्ज करें।',
      errConsent: 'कृपया अभियान के नियमों और गोपनीयता सूचना को स्वीकार करें।',
      errOtpSend: 'अभी SMS OTP भेजा नहीं जा सका। कृपया फिर प्रयास करें।',
      errOtpDigits: 'कृपया अपने SMS OTP के सभी 6 अंक दर्ज करें।',
      errVerifyFailed: 'सत्यापन विफल रहा।',
    },
    dashboard: {
      signInTitle: 'अपना रेफ़रल डैशबोर्ड देखने के लिए लॉगिन करें',
      signInDesc: 'अपना व्यक्तिगत रेफ़रल लिंक पाने और प्रगति देखने के लिए मोबाइल नंबर से पंजीकरण या लॉगिन करें।',
      signInCta: 'भाग लें / लॉगिन करें',
      loadErrorTitle: 'डैशबोर्ड लोड नहीं हो सका',
      loadErrorDesc: 'कृपया पेज रीफ़्रेश करें या थोड़ी देर बाद प्रयास करें।',
      retry: 'फिर प्रयास करें',
      badge: 'प्रतिभागी डैशबोर्ड',
      greeting: 'नमस्ते, {name}',
      phoneLabel: 'मोबाइल ••••••{last4}',
      signOut: 'लॉगआउट',
      verifiedChip: 'सत्यापित',
      pendingWaChip: 'WhatsApp सत्यापन लंबित',
      eligibleLabel: 'योग्य रेफ़रल',
      instantVerifyCaption: 'हर सत्यापित दोस्त तुरंत गिना जाता है',
      verifyTwoStepsTitle: 'WhatsApp सत्यापन (2 चरण)',
      stepALabel: 'चरण A',
      joinChannelCta: 'WhatsApp चैनल से जुड़ें',
      stepBLabel: 'चरण B — आपका JOIN कोड',
      sendOnWhatsapp: 'WhatsApp पर भेजें',
      sameNumberHelper: 'इसी पंजीकृत WhatsApp नंबर से यह पूरा कोड भेजें।',
      sentOnWhatsappToast: 'कोड कॉपी हुआ — WhatsApp पर भेजें!',
      rewardLockedLine: 'इनाम अनलॉक करने के लिए {count} और सत्यापित रेफ़रल चाहिए',
      rewardUnlockedTitle: 'इनाम अनलॉक हुआ!',
      rewardUnlockedDesc: 'बधाई हो — आपने लक्ष्य पूरा कर लिया है। डिलीवरी जानकारी इनाम पेज पर देखें।',
      eligibleHeading: '{eligible} / {target} योग्य रेफ़रल',
      moreToGo: '{count} और शेष',
      targetReached: 'लक्ष्य पूरा हुआ',
      progressAria: 'रेफ़रल पात्रता प्रगति',
      progressNote: 'सत्यापित रेफ़रल तुरंत आपके लक्ष्य में गिने जाते हैं। अस्वीकृत, डुप्लिकेट, स्व-रेफ़रल और असत्यापित रेफ़रल नहीं गिने जाते।',
      linkTitle: 'आपका व्यक्तिगत रेफ़रल लिंक',
      codeLabel: 'कोड: {code}',
      generatingLink: 'लिंक तैयार हो रहा है…',
      shareWhatsapp: 'WhatsApp पर साझा करें',
      nativeShare: 'अन्य माध्यम से साझा करें',
      copyLink: 'लिंक कॉपी करें',
      copied: 'कॉपी हुआ!',
      copiedLink: 'रेफ़रल लिंक कॉपी हो गया!',
      copiedCode: 'सत्यापन संदेश कॉपी हो गया!',
      copiedShareMsg: 'साझा करने का संदेश कॉपी हो गया!',
      copyFailed: 'कॉपी नहीं हो सका। कृपया मैन्युअल रूप से कॉपी करें।',
      joinStepRecorded: 'चैनल जुड़ने का चरण दर्ज हो गया। अब अपना विशिष्ट सत्यापन कोड WhatsApp पर भेजें।',
      joinStepFailed: 'चरण अपडेट नहीं हो सका।',
      waTitle: 'WhatsApp सत्यापन चरण',
      statusContactVerified: 'संपर्क सत्यापित',
      statusJoinPending: 'जुड़ने का दावा — कोड शेष',
      statusActionRequired: 'कार्रवाई आवश्यक',
      waDisclosure:
        'यह पुष्टि करता है कि आपका विशिष्ट कोड संदेश आपके पंजीकृत WhatsApp नंबर से प्राप्त हुआ है (संपर्क सत्यापित / Contact Verified)। WhatsApp चैनल स्वचालित सदस्यता जांच के लिए सार्वजनिक API नहीं देते।',
      joinChannelBtn: '1. WhatsApp चैनल से जुड़ें',
      iClickedJoin: 'मैंने जॉइन पर क्लिक किया',
      uniqueCodeLabel: '2. आपका विशिष्ट सत्यापन कोड',
      expiresPrefix: 'वैधता समाप्त: {date}',
      sendCodeWhatsapp: 'सत्यापन कोड भेजें',
      waNotConfigured: 'एडमिन ने अभी WhatsApp सत्यापन व्यवसाय नंबर सेट नहीं किया है। मैन्युअल समीक्षा के लिए यह कोड कॉपी करें।',
      copyCode: 'कोड कॉपी करें',
      webhookManualNote: 'स्वचालित वेबहुक अभी सेट नहीं है — कोड भेजने के बाद एडमिन समीक्षा करके आपका संपर्क सत्यापित चिह्नित करेंगे।',
      contactVerifiedOn: 'संपर्क सत्यापित तिथि: {date}',
      statVisits: 'लिंक विज़िट',
      statRegistrations: 'पंजीकरण',
      statOtpVerified: 'OTP सत्यापित',
      statContactVerified: 'संपर्क सत्यापित',
      statJoinClaims: 'जॉइन दावे',
      statPending: 'समीक्षा लंबित',
      statEligible: 'योग्य',
      statRejected: 'अस्वीकृत',
      myReferralsTitle: 'मेरे रेफ़रल',
      noReferralsTitle: 'अभी कोई रेफ़रल दर्ज नहीं है',
      noReferralsDesc: 'दोस्तों को आमंत्रित करने के लिए ऊपर दिया अपना लिंक साझा करें।',
      colParticipant: 'प्रतिभागी',
      colPhone: 'मोबाइल',
      colStatus: 'स्थिति',
      colNote: 'टिप्पणी',
      colDate: 'तिथि',
      rewardStatusTitle: 'इनाम की स्थिति',
      rewardStatusDesc: 'सत्यापित रेफ़रल तुरंत आपके लक्ष्य में गिने जाते हैं। अनलॉक होने पर एडमिन इनाम भेजते हैं।',
      viewRewards: 'इनाम देखें',
    },
    rewards: {
      badge: 'अभियान इनाम',
      title: 'विशेष इनाम अनलॉक करें',
      subtitleSignedIn: 'आपके वर्तमान योग्य रेफ़रल: {count}। सत्यापित रेफ़रल तुरंत आपके लक्ष्य में गिने जाते हैं।',
      subtitleSignedOut: 'इनाम अनलॉक करने के लिए सत्यापित रेफ़रल पूरे करें। सत्यापित रेफ़रल तुरंत गिने जाते हैं।',
      emptyTitle: 'अभी कोई इनाम जोड़ा नहीं गया है',
      emptyDesc: 'जैसे ही एडमिन सक्रिय अभियान के लिए इनाम सेट करेंगे, वे यहाँ दिखाई देंगे।',
      backToCampaign: 'अभियान पर वापस जाएँ',
      goalMet: 'लक्ष्य पूरा',
      eligibleRequired: '{count} योग्य रेफ़रल आवश्यक',
      stockLabel: 'उपलब्ध स्टॉक: {stock}',
      claimsTitle: 'आपके इनाम दावे और डिलीवरी',
      courierLabel: 'कूरियर: {name}',
      trackingLabel: 'ट्रैकिंग: {num}',
      trackPackage: 'पैकेज ट्रैक करें',
      participateNow: 'अभी भाग लें',
    },
    terms: {
      badge: 'पारदर्शी नियम',
      title: 'अभियान के नियम और गोपनीयता सूचना',
      subtitle: 'नए रजिस्ट्रेशन के लिए OTP की ज़रूरत नहीं, पुराने सदस्य लॉगिन के लिए SMS OTP, और चैनल की ईमानदार जानकारी।',
      smsTitle: 'आसान रजिस्ट्रेशन और सुरक्षित लॉगिन',
      smsBody: 'नए सदस्य रजिस्ट्रेशन के लिए केवल पूरा नाम और WhatsApp नंबर चाहिए (OTP की ज़रूरत नहीं)। नए डिवाइस पर पुराने खाते में लॉगिन के लिए SMS OTP का उपयोग होता है। प्रति अभियान एक WhatsApp नंबर केवल एक बार पंजीकृत हो सकता है।',
      waTitle: 'WhatsApp सत्यापन की ईमानदार जानकारी',
      waBody: 'WhatsApp चैनल किसी सदस्य की व्यक्तिगत पहचान या चैनल से जुड़ने/छोड़ने की स्वचालित जांच के लिए सार्वजनिक API नहीं देते। "संपर्क सत्यापित" (Contact Verified) यह पुष्टि करता है कि आपका विशिष्ट कोड संदेश आपके पंजीकृत WhatsApp नंबर से प्राप्त हुआ है। संपर्क सत्यापित होते ही प्रत्येक रेफ़रल बिना किसी प्रतीक्षा अवधि के तुरंत आपके लक्ष्य में गिना जाता है।',
      rulesTitle: 'अभियान के नियम और पात्रता',
      rulesFallback:
        '• प्रत्येक अभियान में एक WhatsApp नंबर से केवल एक पंजीकरण और सत्यापन मान्य है।\n• स्वयं के रेफ़रल और डुप्लिकेट खाते अपने आप अवरुद्ध किए जाते हैं।\n• पहले वैध पूर्ण पंजीकरण को रेफ़रल श्रेय मिलता है।\n• प्रत्येक संपर्क सत्यापित रेफ़रल तुरंत आपके लक्ष्य में गिना जाता है।\n• इनाम अनलॉक होने के बाद एडमिन भौतिक इनाम भेजने की प्रक्रिया पूरी करते हैं।',
      privacyTitle: 'गोपनीयता और डेटा सुरक्षा',
      privacyFallback:
        '• OTP कोड, सत्र टोकन और ऐतिहासिक IP पते क्रिप्टोग्राफ़िक रूप से हैश किए जाते हैं।\n• डिवाइस जांच में केवल एक छद्म पहचानकर्ता का उपयोग होता है (कोई आक्रामक फ़िंगरप्रिंटिंग नहीं)।\n• साझा वाई-फ़ाई या हॉस्टल डिवाइस केवल समीक्षा के लिए चिह्नित होते हैं, स्वतः अस्वीकृत नहीं किए जाते।\n• अन्य प्रतिभागियों को आपका पूरा मोबाइल नंबर कभी नहीं दिखाई देता।',
      supportTitle: 'सहायता',
    },
    capture: {
      validating: 'रेफ़रल आमंत्रण की जांच हो रही है…',
      codeLabel: 'कोड:',
      inviteRecorded: 'आमंत्रण दर्ज हुआ',
      invitedBy: '{name} द्वारा आमंत्रित',
      readyDesc: '{campaign} के लिए आपका आमंत्रण तैयार है। अपना व्यक्तिगत रेफ़रल लिंक सक्रिय करने के लिए नाम और WhatsApp नंबर दर्ज करें (OTP की ज़रूरत नहीं)।',
      continueBtn: 'पंजीकरण जारी रखें',
      unavailableTitle: 'आमंत्रण लिंक उपलब्ध नहीं है',
      missingCode: 'रेफ़रल कोड अनुपलब्ध है।',
      invalidCode: 'यह रेफ़रल लिंक अमान्य या निष्क्रिय है।',
      viewCampaign: 'सक्रिय अभियान देखें',
    },
  },
};

export function interpolate(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    values[key] !== undefined ? String(values[key]) : `{${key}}`,
  );
}

interface ReferralI18nContextValue {
  lang: ReferralLang;
  setLang: (next: ReferralLang) => void;
  t: ReferralDictionary;
}

const ReferralI18nContext = createContext<ReferralI18nContextValue>({
  lang: 'en',
  setLang: () => {},
  t: REFERRAL_DICTIONARIES.en,
});

function readStoredLang(): ReferralLang {
  if (typeof window === 'undefined') return 'en';
  try {
    const val = window.localStorage.getItem(REFERRAL_LANG_STORAGE_KEY);
    return val === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

export function ReferralI18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<ReferralLang>(readStoredLang);

  const setLang = (next: ReferralLang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(REFERRAL_LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
  };

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === REFERRAL_LANG_STORAGE_KEY) {
        setLangState(e.newValue === 'hi' ? 'hi' : 'en');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return createElement(
    ReferralI18nContext.Provider,
    { value: { lang, setLang, t: REFERRAL_DICTIONARIES[lang] } },
    children,
  );
}

export function useReferralI18n() {
  return useContext(ReferralI18nContext);
}
