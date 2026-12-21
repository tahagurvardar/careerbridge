import type { AuthDictionary } from "@/i18n/dictionary";

export const auth: AuthDictionary = {
  login: {
    badge: "Təhlükəsiz hesab girişi",
    title: "Karyera iş sahənizə yenidən xoş gəlmisiniz.",
    description:
      "E-poçt və şifrənizlə daxil olun. CareerBridge sizi doğrulanmış platforma rolunuza təyin edilmiş panelə yönləndirəcək.",
    point1: "Verilənlər bazası ilə dəstəklənən sessiyalar",
    point2: "Serverdə doğrulanan rollar",
    point3: "Təhlükəsiz çıxış",
    cardTitle: "Daxil ol",
    cardDescription: "Hesabınıza təyin edilmiş iş sahəsinə davam edin.",
    emailLabel: "E-poçt ünvanı",
    emailPlaceholder: "siz@numune.com",
    passwordLabel: "Şifrə",
    showPassword: "Şifrəni göstər",
    hidePassword: "Şifrəni gizlət",
    submit: "Daxil ol",
    submitting: "Daxil olunur…",
    newTo: "CareerBridge-də yenisiniz?",
    createAccount: "Hesab yarat",
    fallbackError: "E-poçt və ya şifrə yanlışdır.",
  },
  register: {
    introEyebrow: "Yolunuzu seçin",
    introTitle: "Məqsədlərinizə uyğun iş sahəsini yaradın.",
    introDescription:
      "Namizəd və ya İşə götürən hesabı seçin, sonra təhlükəsiz CareerBridge girişinizi yaradın.",
    stepAccountType: "1. Hesab növünü seçin",
    stepAccountTypeDescription:
      "Açıq qeydiyyat yalnız Namizəd və ya İşə götürən kimi mümkündür.",
    candidateTitle: "Namizəd",
    candidateDescription: "İmkanları kəşf edin və karyera iş sahənizi qurun.",
    candidatePoint1: "Peşəkar profil",
    candidatePoint2: "Müraciətlər",
    candidatePoint3: "Yadda saxlanan imkanlar",
    recruiterTitle: "İşə götürən",
    recruiterDescription:
      "Gələcək işə qəbul fəaliyyətiniz üçün iş sahəsi hazırlayın.",
    recruiterPoint1: "Şirkət iş sahəsi",
    recruiterPoint2: "Elan dərci",
    recruiterPoint3: "Namizəd baxışı",
    stepCreate: "2. Hesabınızı yaradın",
    stepCreateDescription:
      "Əlçatan bir e-poçt istifadə edin. Təsdiqləmək üçün keçid göndərəcəyik.",
    reviewTitle: "Zəhmət olmasa qeydiyyatınızı nəzərdən keçirin",
    openingDashboard: "Paneliniz açılır…",
    fullNameLabel: "Ad soyad",
    fullNamePlaceholder: "Əli Məmmədov",
    emailLabel: "E-poçt ünvanı",
    emailPlaceholder: "siz@numune.com",
    passwordLabel: "Şifrə",
    passwordGuidance:
      "12–128 simvol istifadə edin. Uzun, unikal şifrə ifadəsi yaxşı işləyir.",
    confirmPasswordLabel: "Şifrəni təsdiqlə",
    termsLabel: "Xidmət Şərtlərini və Məxfilik Siyasətini qəbul edirəm.",
    submit: "Hesab yarat",
    submitting: "Hesab yaradılır…",
    alreadyHaveAccount: "Artıq hesabınız var?",
    signIn: "Daxil ol",
    fallbackError:
      "Hesabınızı yarada bilmədik. Zəhmət olmasa bir azdan yenidən cəhd edin.",
  },
  serverMessages: {
    checkFields: "İşarələnmiş sahələri yoxlayıb yenidən cəhd edin.",
    accountReady: "CareerBridge hesabınız hazırdır.",
    signedIn: "Uğurla daxil oldunuz.",
    invalidCredentials: "E-poçt və ya şifrə yanlışdır.",
    tooManyAttempts:
      "Həddindən artıq cəhd edildi. Bir dəqiqə gözləyib yenidən cəhd edin.",
    emailUnavailable:
      "Bu e-poçt ilə hesab yaradıla bilmədi. Daxil olmağı sınayın və ya başqa e-poçt istifadə edin.",
    emailUnavailableField: "Bu e-poçt yeni hesab üçün istifadə oluna bilməz.",
    registrationFailed:
      "Hesabınızı yarada bilmədik. Zəhmət olmasa yenidən cəhd edin.",
    registrationFailedRetry:
      "Hesabınızı yarada bilmədik. Zəhmət olmasa bir azdan yenidən cəhd edin.",
    signInFailed:
      "Sizi daxil edə bilmədik. Zəhmət olmasa bir azdan yenidən cəhd edin.",
  },
  recovery: {
    forgotLink: "Şifrənizi unutmusunuz?",
    resetDoneNotice: "Şifrəniz dəyişdirildi. Yeni şifrənizlə daxil olun.",
    forgot: {
      badge: "Hesabın bərpası",
      title: "Şifrənizi sıfırlayın.",
      description:
        "Hesabınızın e-poçtunu daxil edin. Hesab varsa, qısa müddət etibarlı olan birdəfəlik keçid göndəririk.",
      cardTitle: "Şifrəni unutdum",
      cardDescription:
        "Hesab mövcuddursa sıfırlama göstərişlərini e-poçtla göndəririk.",
      emailLabel: "E-poçt ünvanı",
      emailPlaceholder: "siz@numune.az",
      submit: "Sıfırlama keçidi göndər",
      submitting: "Göndərilir…",
      backToSignIn: "Girişə qayıt",
      sentMessage:
        "Bu e-poçt üçün hesab varsa, sıfırlama keçidi göndərildi. Keçid 30 dəqiqə etibarlıdır və yalnız bir dəfə işləyir.",
      fallbackError:
        "Sorğunu emal edə bilmədik. Zəhmət olmasa bir azdan yenidən cəhd edin.",
    },
    reset: {
      badge: "Hesabın bərpası",
      title: "Yeni şifrə seçin.",
      description:
        "Uzun və unikal şifrə istifadə edin. Sıfırlama bütün cihazlardakı sessiyalarınızı bağlayır.",
      cardTitle: "Yeni şifrə",
      cardDescription: "Yeni şifrənizi daxil edin və təsdiqləyin.",
      passwordLabel: "Yeni şifrə",
      confirmPasswordLabel: "Yeni şifrəni təsdiqləyin",
      submit: "Şifrəni dəyiş",
      submitting: "Dəyişdirilir…",
      invalidTitle: "Bu sıfırlama keçidi etibarlı deyil.",
      invalidMessage:
        "Keçid yanlış, vaxtı keçmiş və ya artıq istifadə olunub. Yenisini sorğulayın.",
      requestNew: "Yeni keçid sorğula",
      fallbackError: "Şifrəni dəyişə bilmədik. Keçidin vaxtı bitmiş ola bilər.",
    },
    verified: {
      resend: {
        emailLabel: "E-poçt ünvanı",
        submit: "Yeni keçid göndər",
        submitting: "Göndərilir…",
        sent: "Ünvan doğrulanmamış hesaba aiddirsə, yeni doğrulama keçidi göndərildi.",
        fallbackError:
          "Keçidi göndərə bilmədik. Zəhmət olmasa bir azdan yenidən cəhd edin.",
      },
      badge: "E-poçt doğrulaması",
      successTitle: "E-poçt doğrulandı.",
      successMessage: "Təşəkkürlər. E-poçt ünvanınız artıq doğrulanıb.",
      failureTitle: "Doğrulama keçidi etibarlı deyil.",
      failureMessage:
        "Doğrulama keçidi yanlış və ya vaxtı keçmişdir. Yenisini almaq üçün daxil olun.",
      signIn: "Girişə keç",
    },
    serverMessages: {
      checkInbox:
        "Ünvanınızı təsdiqləmək üçün e-poçtunuzu yoxlayın, sonra daxil olun.",
      verificationRequired:
        "Əvvəlcə e-poçtunuzu doğrulayın. Keçid yoxdursa, yenisini göndərdik.",
      tooManyAttempts:
        "Həddindən çox cəhd. Zəhmət olmasa gözləyib yenidən cəhd edin.",
    },
  },
};
