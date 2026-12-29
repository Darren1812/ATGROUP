'use client';

import React, { useState } from "react";
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ToastProvider';
import { useAuth } from '@/context/AuthContext';
import Image from "next/image";
import { Eye, EyeOff, LoaderCircle, LockKeyhole, UserRound } from 'lucide-react';

const LoginPage: React.FC = () => {
  const [nameUse, setNameUse] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const addToast = useToast();
  const { login } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}/api/Account/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nameUse, password }),
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          addToast(data.message, 'success');
          login(data.user);
          router.push('/dashboard');
        } else {
          addToast(data.reminder || 'Login failed', 'error');
        }
      } else {
        const errorData = await response.json();
        addToast(errorData.message || 'Login failed', 'error');
      }
    } catch (error) {
      console.error('Error during login:', error);
      addToast('An error occurred during login.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="relative isolate flex min-h-dvh items-center justify-center overflow-hidden bg-[linear-gradient(135deg,#57bed4_0%,#2699bf_50%,#2874a5_100%)] px-5 py-4 sm:px-8 sm:py-10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-28 -top-32 h-80 w-80 rounded-full border border-white/20" />
        <div className="absolute -left-16 -top-20 h-56 w-56 rounded-full border border-white/15" />
        <div className="absolute -bottom-48 -right-28 h-[34rem] w-[34rem] rounded-full border border-white/15" />
        <div className="absolute inset-0 opacity-20 [background-image:radial-gradient(rgba(255,255,255,.72)_1px,transparent_1px)] [background-size:24px_24px]" />
        <div className="absolute right-[8%] top-[12%] h-28 w-28 rounded-full bg-cyan-200/20 blur-2xl" />
      </div>

      <section className="relative grid w-full max-w-6xl overflow-hidden rounded-[24px] border border-white/70 bg-white shadow-[0_28px_90px_rgba(11,51,77,0.28)] sm:rounded-[32px] lg:min-h-[620px] lg:grid-cols-[0.92fr_1.08fr]">
        <div className="order-2 flex flex-col justify-center px-5 py-6 sm:px-12 sm:py-12 lg:order-1 lg:px-14 xl:px-20">
          <div className="relative mb-5 h-10 w-[150px] overflow-hidden sm:mb-7 sm:h-12 sm:w-[180px]" aria-label="AT Group">
            <Image
              src="/images/logo-top-panel-atgroup.png"
              alt="AT Group"
              width={180}
              height={180}
              className="absolute left-0 top-[-58px] h-[150px] w-[150px] object-contain sm:top-[-70px] sm:h-[180px] sm:w-[180px]"
              priority
            />
          </div>

          <div className="mb-6 sm:mb-8">
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-sky-700 sm:mb-2 sm:text-xs sm:tracking-[0.2em]">AT Group Workspace</p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl">Welcome back</h1>
            <p className="mt-1.5 max-w-sm text-[13px] leading-5 text-slate-500 sm:mt-2 sm:text-sm sm:leading-6">Sign in with your account to continue to the company workspace.</p>
          </div>

          <form onSubmit={handleSubmit} className="w-full max-w-md space-y-4 sm:space-y-5">
            <div>
              <label htmlFor="login-username" className="mb-1.5 block text-[13px] font-semibold text-slate-700 sm:mb-2 sm:text-sm">Username</label>
              <div className="relative">
                <UserRound aria-hidden="true" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-username"
                  type="text"
                  value={nameUse}
                  onChange={(e) => setNameUse(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-sky-500 focus:bg-white focus:ring-4 focus:ring-sky-500/10 sm:h-12"
                  placeholder="Enter your username"
                  autoComplete="username"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-[13px] font-semibold text-slate-700 sm:mb-2 sm:text-sm">Password</label>
              <div className="relative">
                <LockKeyhole aria-hidden="true" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-11 pr-12 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-sky-500 focus:bg-white focus:ring-4 focus:ring-sky-500/10 sm:h-12"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#c62d45] px-4 text-sm font-bold text-white shadow-lg shadow-rose-900/15 transition hover:bg-[#ae233a] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-500/25 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70 sm:mt-2 sm:h-12"
            >
              {isLoading ? <><LoaderCircle size={18} className="animate-spin" /> Signing in...</> : 'Sign in'}
            </button>
          </form>

          <p className="mt-5 text-center text-[11px] leading-5 text-slate-400 sm:mt-7 sm:text-left sm:text-xs">Need help signing in? Contact your system administrator.</p>
          <p className="mt-4 text-center text-[11px] text-slate-400 sm:mt-6 sm:text-left sm:text-xs">© {new Date().getFullYear()} AT Group. All rights reserved.</p>
        </div>

        <div className="group relative order-1 flex h-[155px] items-center justify-center overflow-hidden bg-[linear-gradient(145deg,#e9f8fc_0%,#d9eff7_48%,#cce7f1_100%)] sm:h-[210px] lg:order-2 lg:h-auto lg:min-h-[620px]">
          <div aria-hidden="true" className="absolute -right-24 -top-28 h-80 w-80 rounded-full bg-white/60 blur-2xl" />
          <div aria-hidden="true" className="absolute -bottom-36 -left-20 h-80 w-80 rounded-full bg-sky-300/35 blur-3xl" />
          <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(255,255,255,.75),transparent_58%)]" />
          <Image
            src="/images/copier-login.png"
            alt="Multifunction copier"
            width={1600}
            height={1600}
            priority
            className="relative z-10 h-[225px] w-[225px] shrink-0 object-contain transition-transform duration-700 group-hover:scale-[1.04] sm:h-[260px] sm:w-[260px] lg:absolute lg:inset-0 lg:m-auto lg:h-[112%] lg:w-[112%]"
          />
          <div className="absolute bottom-5 left-5 z-20 hidden rounded-2xl border border-white/70 bg-white/75 px-4 py-3 shadow-lg shadow-sky-900/5 backdrop-blur-md lg:block xl:bottom-8 xl:left-8">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-sky-700">AT Group</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-700">Work smarter, together.</p>
          </div>
          <div aria-hidden="true" className="absolute bottom-5 right-5 z-20 hidden h-11 w-11 rounded-full border border-white/80 bg-white/60 shadow-sm backdrop-blur lg:block xl:bottom-8 xl:right-8" />
        </div>
      </section>
    </main>
  );
};

export default LoginPage;
