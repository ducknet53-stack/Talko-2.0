import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  Moon,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import {
  checkUsernameAvailability,
  fetchOwnProfile,
  logSupabaseError,
  mapAuthError,
  upsertOwnProfile,
  validateDisplayName,
  validateUsername,
} from '../lib/profiles';
import { supabase, supabaseConfigStatus } from '../lib/supabase';
import type { ThemeMode } from '../types/talko';
import { TalkoLogo } from './TalkoLogo';

interface AuthScreenProps {
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  onAuthSuccess?: () => void;
}

type AuthMode = 'signin' | 'signup';

type LiveUsernameCheckState =
  | { status: 'idle' }
  | { status: 'invalid'; message: string }
  | { status: 'checking' }
  | { status: 'available' }
  | { status: 'taken' }
  | { status: 'error'; message: string };

export const AuthScreen: React.FC<AuthScreenProps> = ({
  theme,
  onThemeChange,
  onAuthSuccess,
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameCheck, setUsernameCheck] = useState<LiveUsernameCheckState>({
    status: 'idle',
  });
  const usernameCheckSeqRef = useRef(0);
  const [submitting, setSubmitting] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<
    string | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    const seq = ++usernameCheckSeqRef.current;

    if (mode !== 'signup') {
      setUsernameCheck({ status: 'idle' });
      return;
    }

    const trimmed = username.trim();
    if (!trimmed) {
      setUsernameCheck({ status: 'idle' });
      return;
    }

    const formatErr = validateUsername(trimmed);
    if (formatErr) {
      setUsernameCheck({ status: 'invalid', message: formatErr });
      return;
    }

    setUsernameCheck({ status: 'checking' });

    const timer = window.setTimeout(() => {
      void (async () => {
        const res = await checkUsernameAvailability(trimmed);
        if (usernameCheckSeqRef.current !== seq) return;

        if (res.status === 'available') {
          setUsernameCheck({ status: 'available' });
        } else if (res.status === 'taken') {
          setUsernameCheck({ status: 'taken' });
        } else if (res.status === 'invalid') {
          setUsernameCheck({
            status: 'invalid',
            message: res.error || 'Kullanıcı adı kurallara uymuyor.',
          });
        } else {
          setUsernameCheck({
            status: 'error',
            message: res.error || 'Kullanıcı adı şu anda kontrol edilemedi.',
          });
        }
      })();
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [mode, username]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    setInfoMsg(null);
    if (nextMode === 'signup') {
      setPendingVerificationEmail(null);
    }
    setShowPassword(false);
  };

  const handleResendVerification = async () => {
    if (!pendingVerificationEmail || resendingEmail) return;
    if (!supabase || !supabaseConfigStatus.configured) {
      setErrorMsg('Supabase bağlantısı yapılandırılmadığı için doğrulama gönderilemedi.');
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);
    setResendingEmail(true);

    try {
      const emailRedirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;

      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: pendingVerificationEmail,
        options: emailRedirectTo ? { emailRedirectTo } : undefined,
      });

      if (error) {
        logSupabaseError('resendVerification', error);
        setErrorMsg(mapAuthError(error));
        return;
      }

      setInfoMsg(
        `${pendingVerificationEmail} adresine yeni doğrulama bağlantısı gönderildi. Gelen kutunuzu ve spam klasörünü kontrol edin.`
      );
    } catch (err) {
      logSupabaseError('resendVerification exception', err);
      const errMessage = err instanceof Error ? err.message : '';
      setErrorMsg(
        errMessage
          ? mapAuthError({ message: errMessage })
          : 'Doğrulama e-postası yeniden gönderilirken hata oluştu.'
      );
    } finally {
      setResendingEmail(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setInfoMsg(null);

    if (!supabase || !supabaseConfigStatus.configured) {
      setErrorMsg(
        supabaseConfigStatus.errorMessage ||
          'Supabase bağlantısı yapılandırılmadığı için oturum açılamıyor.'
      );
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Lütfen geçerli bir e-posta adresi girin.');
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Şifre en az 6 karakter olmalıdır.');
      return;
    }

    if (mode === 'signup') {
      const nameErr = validateDisplayName(displayName);
      if (nameErr) {
        setErrorMsg(nameErr);
        return;
      }

      const usernameErr = validateUsername(username);
      if (usernameErr) {
        setErrorMsg(usernameErr);
        return;
      }
    }

    setSubmitting(true);

    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          logSupabaseError('signInWithPassword', error);
          if (
            error.code === 'email_not_confirmed' ||
            error.message.toLowerCase().includes('email not confirmed')
          ) {
            setPendingVerificationEmail(trimmedEmail);
          }
          setErrorMsg(mapAuthError(error));
          return;
        }

        setPendingVerificationEmail(null);
        onAuthSuccess?.();
        return;
      }

      // Sign-up flow: verify username uniqueness against Supabase first
      const availRes = await checkUsernameAvailability(username);
      if (availRes.status === 'taken') {
        setUsernameCheck({ status: 'taken' });
        setErrorMsg('Bu kullanıcı adı kullanılıyor. Lütfen başka bir ad deneyin.');
        return;
      }
      if (availRes.status === 'invalid') {
        setUsernameCheck({
          status: 'invalid',
          message: availRes.error || 'Kullanıcı adı kurallara uymuyor.',
        });
        setErrorMsg(availRes.error || 'Kullanıcı adı kurallara uymuyor.');
        return;
      }
      if (availRes.status === 'error' && !availRes.rpcMissing) {
        setUsernameCheck({
          status: 'error',
          message: availRes.error || 'Kullanıcı adı kontrol edilemedi.',
        });
        setErrorMsg(
          availRes.error ||
            'Kullanıcı adı kontrolü tamamlanamadı. Lütfen tekrar deneyin.'
        );
        return;
      }

      const cleanUsername = username.trim();
      const cleanDisplayName = displayName.trim();
      const emailRedirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;

      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: {
            username: cleanUsername,
            display_name: cleanDisplayName,
          },
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
        },
      });

      if (error) {
        logSupabaseError('signUp', error);
        setPendingVerificationEmail(null);
        if (error.message.toLowerCase().includes('database error saving new user')) {
          const recheck = await checkUsernameAvailability(cleanUsername);
          if (recheck.status === 'taken') {
            setUsernameCheck({ status: 'taken' });
            setErrorMsg(
              'Bu kullanıcı adı kullanılıyor. Lütfen başka bir kullanıcı adı seçin.'
            );
            return;
          }
        }
        setErrorMsg(mapAuthError(error));
        return;
      }

      if (!data.user) {
        console.error('[Talko Auth / signUp] Eksik kullanıcı yanıtı:', data);
        setErrorMsg('Kayıt yanıtı eksik döndü. Hesap oluşturulamadı.');
        return;
      }

      // When email confirmation is enabled, Supabase returns empty identities for an already-registered email
      if (
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        console.warn(
          '[Talko Auth / signUp] Boş identities dizisi döndü (e-posta zaten kayıtlı olabilir).',
          { userId: data.user.id }
        );
        setPendingVerificationEmail(null);
        setErrorMsg(
          'Bu e-posta adresiyle kayıtlı bir hesap zaten var. Giriş yapmayı deneyin.'
        );
        return;
      }

      if (data.session) {
        setPendingVerificationEmail(null);
        // Prefer trigger-created profile; only insert/upsert if missing
        const { profile: existingProfile, error: fetchError } =
          await fetchOwnProfile(data.user.id);

        if (!existingProfile) {
          const { profile: createdProfile, error: upsertError } =
            await upsertOwnProfile({
              id: data.user.id,
              username: cleanUsername,
              display_name: cleanDisplayName,
              about: '',
            });

          if (upsertError || !createdProfile) {
            setErrorMsg(
              upsertError ||
                fetchError ||
                'Hesap oluşturuldu ancak profil kaydı veritabanına yazılamadı.'
            );
            return;
          }
        }

        onAuthSuccess?.();
      } else {
        console.info('[Talko Auth / signUp] E-posta doğrulaması bekleniyor.', {
          userId: data.user.id,
          emailConfirmedAt: data.user.email_confirmed_at ?? null,
        });
        setPendingVerificationEmail(trimmedEmail);
        setInfoMsg(null);
        setMode('signin');
        setPassword('');
      }
    } catch (err) {
      logSupabaseError('handleSubmit', err);
      const errMessage = err instanceof Error ? err.message : '';
      setErrorMsg(
        errMessage
          ? mapAuthError({ message: errMessage })
          : 'Bağlantı sırasında beklenmeyen bir hata oluştu.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 flex flex-col transition-colors">
      {/* Top Bar */}
      <header className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shrink-0">
        <TalkoLogo size={32} showWordmark />
        <button
          type="button"
          onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
          aria-label={
            theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'
          }
          className="min-w-[44px] min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 inline-flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-4 h-4 text-blue-400" />
              <span className="hidden sm:inline">Açık Tema</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-[#0066FF]" />
              <span className="hidden sm:inline">Koyu Tema</span>
            </>
          )}
        </button>
      </header>

      {/* Auth Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-lg overflow-hidden">
          <div className="h-2 bg-[#0066FF]" />

          <div className="p-6 sm:p-7 space-y-5">
            <div className="text-center space-y-1.5">
              <div className="inline-flex justify-center mb-1">
                <TalkoLogo size={44} showWordmark={false} />
              </div>
              <h1 className="font-display text-xl font-bold text-gray-900 dark:text-white">
                {mode === 'signin'
                  ? 'Talko’ya Giriş Yap'
                  : 'Talko Hesabı Oluştur'}
              </h1>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {mode === 'signin'
                  ? 'Sohbetlerinize devam etmek için oturum açın.'
                  : 'Hemen ücretsiz Talko profilinizi oluşturun.'}
              </p>
            </div>

            {/* Mode Switcher */}
            <div
              role="tablist"
              aria-label="Oturum seçenekleri"
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                onClick={() => switchMode('signin')}
                className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                  mode === 'signin'
                    ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-blue-400 shadow-2xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                Giriş Yap
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-blue-400 shadow-2xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                Kayıt Ol
              </button>
            </div>

            {!supabaseConfigStatus.configured && (
              <div
                role="alert"
                className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {supabaseConfigStatus.errorMessage ||
                    'Supabase bağlantısı yapılandırılmadı.'}
                </span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3.5 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {pendingVerificationEmail && (
              <div
                role="status"
                className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/90 dark:bg-blue-950/40 p-3.5 space-y-2.5 text-xs text-gray-700 dark:text-gray-200"
              >
                <div className="flex items-start gap-2.5">
                  <MailCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#0066FF] dark:text-blue-400" />
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold text-[#0066FF] dark:text-blue-300">
                      E-posta doğrulaması bekleniyor
                    </p>
                    <p className="leading-relaxed break-words [overflow-wrap:anywhere]">
                      <span className="font-medium text-gray-900 dark:text-white">
                        {pendingVerificationEmail}
                      </span>{' '}
                      adresine doğrulama bağlantısı gönderildi. Hesabınız henüz
                      onaylanmadığı için giriş yapmadan önce gelen kutunuzdaki
                      (veya spam klasöründeki) bağlantıya tıklayın.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={resendingEmail}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-gray-900 text-[#0066FF] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {resendingEmail ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Doğrulama e-postasını tekrar gönder</span>
                </button>
              </div>
            )}

            {infoMsg && (
              <div
                role="status"
                className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/30 p-3.5 flex items-start gap-2.5 text-xs text-[#0066FF] dark:text-blue-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {mode === 'signup' && (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-display-name"
                      className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                    >
                      Görünen Ad
                    </label>
                    <input
                      id="auth-display-name"
                      type="text"
                      required
                      maxLength={40}
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Adınız"
                      className="w-full h-11 px-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-username"
                      className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                    >
                      Kullanıcı Adı
                    </label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3.5 text-sm font-medium text-gray-400 dark:text-gray-500 select-none">
                        @
                      </span>
                      <input
                        id="auth-username"
                        type="text"
                        required
                        maxLength={24}
                        autoComplete="username"
                        aria-describedby="auth-username-status"
                        aria-invalid={
                          usernameCheck.status === 'taken' ||
                          usernameCheck.status === 'invalid'
                        }
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="kullanici_adi"
                        className={`w-full h-11 pl-8 pr-10 rounded-xl bg-gray-50 dark:bg-gray-800 border text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:border-transparent outline-none transition-all ${
                          usernameCheck.status === 'taken'
                            ? 'border-red-400 dark:border-red-700 focus:ring-red-500'
                            : usernameCheck.status === 'available'
                              ? 'border-emerald-400 dark:border-emerald-700 focus:ring-emerald-500'
                              : 'border-gray-200 dark:border-gray-700 focus:ring-[#0066FF]'
                        }`}
                      />
                      <span className="absolute right-3 flex items-center justify-center pointer-events-none">
                        {usernameCheck.status === 'checking' && (
                          <Loader2
                            className="w-4 h-4 animate-spin text-[#0066FF] dark:text-blue-400"
                            aria-hidden="true"
                          />
                        )}
                        {usernameCheck.status === 'available' && (
                          <Check
                            className="w-4 h-4 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                        )}
                        {usernameCheck.status === 'taken' && (
                          <X
                            className="w-4 h-4 text-red-600 dark:text-red-400"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </div>
                    <div
                      id="auth-username-status"
                      aria-live="polite"
                      className="min-h-[18px]"
                    >
                      {usernameCheck.status === 'checking' ? (
                        <p className="text-xs text-[#0066FF] dark:text-blue-400 inline-flex items-center gap-1.5">
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin shrink-0"
                            aria-hidden="true"
                          />
                          <span>Kontrol ediliyor…</span>
                        </p>
                      ) : usernameCheck.status === 'available' ? (
                        <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Kullanıcı adı kullanılabilir</span>
                        </p>
                      ) : usernameCheck.status === 'taken' ? (
                        <p className="text-xs font-medium text-red-600 dark:text-red-400 inline-flex items-center gap-1">
                          <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Bu kullanıcı adı kullanılıyor</span>
                        </p>
                      ) : usernameCheck.status === 'invalid' ||
                        usernameCheck.status === 'error' ? (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          {usernameCheck.message}
                        </p>
                      ) : (
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          3–24 karakter; harf, rakam, nokta (.) ve alt çizgi (_) kullanın.
                        </p>
                      )}
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                >
                  E-posta
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ornek@eposta.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-semibold text-gray-700 dark:text-gray-300"
                >
                  Şifre
                </label>
                <div className="relative flex items-center">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={
                      mode === 'signin' ? 'current-password' : 'new-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="En az 6 karakter"
                    className="w-full h-11 pl-3.5 pr-12 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:bg-white dark:focus:bg-gray-900 focus:ring-2 focus:ring-[#0066FF] focus:border-transparent outline-none transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'
                    }
                    className="min-w-[44px] min-h-[44px] absolute right-0 flex items-center justify-center text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !supabaseConfigStatus.configured}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {mode === 'signin'
                        ? 'Giriş yapılıyor...'
                        : 'Hesap oluşturuluyor...'}
                    </span>
                  </>
                ) : (
                  <span>{mode === 'signin' ? 'Giriş Yap' : 'Kayıt Ol'}</span>
                )}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
};
