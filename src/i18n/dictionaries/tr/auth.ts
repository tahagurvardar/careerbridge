import type { AuthDictionary } from "@/i18n/dictionary";

export const auth: AuthDictionary = {
  login: {
    badge: "Güvenli hesap erişimi",
    title: "Kariyer çalışma alanınıza tekrar hoş geldiniz.",
    description:
      "E-posta ve şifrenizle giriş yapın. CareerBridge sizi doğrulanmış platform rolünüze atanmış panele yönlendirir.",
    point1: "Veritabanı destekli oturumlar",
    point2: "Sunucu doğrulamalı roller",
    point3: "Güvenli çıkış",
    cardTitle: "Giriş yap",
    cardDescription: "Hesabınıza atanmış çalışma alanına devam edin.",
    emailLabel: "E-posta adresi",
    emailPlaceholder: "siz@ornek.com",
    passwordLabel: "Şifre",
    showPassword: "Şifreyi göster",
    hidePassword: "Şifreyi gizle",
    submit: "Giriş yap",
    submitting: "Giriş yapılıyor…",
    newTo: "CareerBridge'de yeni misiniz?",
    createAccount: "Hesap oluştur",
    fallbackError: "E-posta veya şifre hatalı.",
  },
  register: {
    introEyebrow: "Yolunuzu seçin",
    introTitle: "Hedeflerinize uygun çalışma alanını oluşturun.",
    introDescription:
      "Aday veya İşe Alım Uzmanı hesabı seçin, ardından güvenli CareerBridge girişinizi oluşturun.",
    stepAccountType: "1. Hesap türünü seçin",
    stepAccountTypeDescription:
      "Herkese açık kayıt yalnızca Aday veya İşe Alım Uzmanı olarak yapılabilir.",
    candidateTitle: "Aday",
    candidateDescription:
      "Fırsatları keşfedin ve kariyer çalışma alanınızı oluşturun.",
    candidatePoint1: "Profesyonel profil",
    candidatePoint2: "Başvurular",
    candidatePoint3: "Kaydedilen fırsatlar",
    recruiterTitle: "İşe Alım Uzmanı",
    recruiterDescription:
      "Gelecekteki işe alım faaliyetleriniz için bir çalışma alanı hazırlayın.",
    recruiterPoint1: "Şirket çalışma alanı",
    recruiterPoint2: "İlan yayınlama",
    recruiterPoint3: "Aday inceleme",
    stepCreate: "2. Hesabınızı oluşturun",
    stepCreateDescription:
      "Erişebildiğiniz bir e-posta kullanın. Doğrulamak için bir bağlantı göndereceğiz.",
    reviewTitle: "Lütfen kaydınızı gözden geçirin",
    openingDashboard: "Paneliniz açılıyor…",
    fullNameLabel: "Ad soyad",
    fullNamePlaceholder: "Ali Yılmaz",
    emailLabel: "E-posta adresi",
    emailPlaceholder: "siz@ornek.com",
    passwordLabel: "Şifre",
    passwordGuidance:
      "12–128 karakter kullanın. Uzun ve benzersiz bir parola cümlesi iyi çalışır.",
    confirmPasswordLabel: "Şifreyi doğrula",
    termsLabel: "Hizmet Şartları'nı ve Gizlilik Politikası'nı kabul ediyorum.",
    submit: "Hesap oluştur",
    submitting: "Hesap oluşturuluyor…",
    alreadyHaveAccount: "Zaten hesabınız var mı?",
    signIn: "Giriş yap",
    fallbackError:
      "Hesabınızı oluşturamadık. Lütfen kısa süre sonra tekrar deneyin.",
  },
  serverMessages: {
    checkFields: "İşaretlenen alanları kontrol edip tekrar deneyin.",
    accountReady: "CareerBridge hesabınız hazır.",
    signedIn: "Başarıyla giriş yapıldı.",
    invalidCredentials: "E-posta veya şifre hatalı.",
    tooManyAttempts:
      "Çok fazla deneme yapıldı. Lütfen bir dakika bekleyip tekrar deneyin.",
    emailUnavailable:
      "Bu e-posta ile hesap oluşturulamadı. Giriş yapmayı deneyin veya başka bir e-posta kullanın.",
    emailUnavailableField: "Bu e-posta yeni bir hesap için kullanılamaz.",
    registrationFailed: "Hesabınızı oluşturamadık. Lütfen tekrar deneyin.",
    registrationFailedRetry:
      "Hesabınızı oluşturamadık. Lütfen kısa süre sonra tekrar deneyin.",
    signInFailed: "Giriş yapılamadı. Lütfen kısa süre sonra tekrar deneyin.",
  },
  recovery: {
    forgotLink: "Şifrenizi mi unuttunuz?",
    resetDoneNotice: "Şifreniz değiştirildi. Yeni şifrenizle giriş yapın.",
    forgot: {
      badge: "Hesap kurtarma",
      title: "Şifrenizi sıfırlayın.",
      description:
        "Hesabınızın e-postasını girin. Hesap varsa, kısa süre geçerli ve tek kullanımlık bir bağlantı göndeririz.",
      cardTitle: "Şifremi unuttum",
      cardDescription:
        "Hesap mevcutsa sıfırlama yönergelerini e-posta ile göndeririz.",
      emailLabel: "E-posta adresi",
      emailPlaceholder: "ornek@eposta.com",
      submit: "Sıfırlama bağlantısı gönder",
      submitting: "Gönderiliyor…",
      backToSignIn: "Girişe dön",
      sentMessage:
        "Bu e-posta için bir hesap varsa sıfırlama bağlantısı gönderildi. Bağlantı 30 dakika geçerlidir ve yalnızca bir kez çalışır.",
      fallbackError: "İstek işlenemedi. Lütfen kısa süre sonra tekrar deneyin.",
    },
    reset: {
      badge: "Hesap kurtarma",
      title: "Yeni bir şifre seçin.",
      description:
        "Uzun ve benzersiz bir şifre kullanın. Sıfırlama tüm cihazlardaki oturumlarınızı kapatır.",
      cardTitle: "Yeni şifre",
      cardDescription: "Yeni şifrenizi girin ve doğrulayın.",
      passwordLabel: "Yeni şifre",
      confirmPasswordLabel: "Yeni şifreyi doğrulayın",
      submit: "Şifreyi değiştir",
      submitting: "Değiştiriliyor…",
      invalidTitle: "Bu sıfırlama bağlantısı geçerli değil.",
      invalidMessage:
        "Bağlantı geçersiz, süresi dolmuş veya daha önce kullanılmış. Yeni bir bağlantı isteyin.",
      requestNew: "Yeni bağlantı iste",
      fallbackError:
        "Şifre değiştirilemedi. Bağlantının süresi dolmuş olabilir.",
    },
    verified: {
      resend: {
        emailLabel: "E-posta adresi",
        submit: "Yeni bağlantı gönder",
        submitting: "Gönderiliyor…",
        sent: "Adres doğrulanmamış bir hesaba aitse yeni doğrulama bağlantısı gönderildi.",
        fallbackError:
          "Bağlantı gönderilemedi. Lütfen kısa süre sonra tekrar deneyin.",
      },
      badge: "E-posta doğrulama",
      successTitle: "E-posta doğrulandı.",
      successMessage: "Teşekkürler. E-posta adresiniz artık doğrulandı.",
      failureTitle: "Doğrulama bağlantısı geçerli değil.",
      failureMessage:
        "Doğrulama bağlantısı geçersiz veya süresi dolmuş. Yeni bağlantı istemek için giriş yapın.",
      signIn: "Girişe git",
    },
    serverMessages: {
      checkInbox:
        "Adresinizi doğrulamak için e-postanızı kontrol edin, ardından giriş yapın.",
      verificationRequired:
        "Önce e-postanızı doğrulayın. Bağlantı yoksa yeni bir tane gönderdik.",
      tooManyAttempts: "Çok fazla deneme. Lütfen bekleyip tekrar deneyin.",
    },
  },
};
