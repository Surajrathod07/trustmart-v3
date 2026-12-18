import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Building2,
  UserCheck,
  QrCode,
  ArrowRight,
  Lock,
  CheckCircle2,
  ScanLine,
} from 'lucide-react';
import { TrustMartLogo, ProductImage } from '../components/NeumorphicUI';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest, formatInr } from '../services/api';
import type { ProductListing } from '../types';

export const LandingPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [featuredProducts, setFeaturedProducts] = useState<ProductListing[]>([]);

  useEffect(() => {
    apiRequest<{ products: ProductListing[] }>('/api/products')
      .then((data) => setFeaturedProducts(data.products.slice(0, 4)))
      .catch(() => setFeaturedProducts([]));
  }, []);

  const primaryDestination =
    user?.role === 'COMPANY'
      ? '/company'
      : user?.role === 'CUSTOMER'
      ? '/customer'
      : '/customer/auth';

  return (
    <div className="min-h-screen bg-[#EAECEF] text-[#1A202C] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#EAECEF]/90 backdrop-blur-md border-b border-slate-300/50">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-8">
          <Link to="/" className="whitespace-nowrap shrink-0">
            <TrustMartLogo />
          </Link>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a
              href="#mechanism"
              className="hover:text-[#1A202C] transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#architecture"
              className="hover:text-[#1A202C] transition-colors whitespace-nowrap shrink-0"
            >
              Cryptography
            </a>
            <a
              href="#catalogue"
              className="hover:text-[#1A202C] transition-colors whitespace-nowrap shrink-0"
            >
              Catalogue
            </a>
            <Link
              to="/company/auth"
              className="hover:text-[#1A202C] transition-colors whitespace-nowrap shrink-0"
            >
              Manufacturers
            </Link>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate(primaryDestination)}
              className="neu-btn-primary rounded-xl px-4 py-2 text-xs md:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {user ? 'Open Dashboard' : 'Customer Portal'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-4 md:px-8 pt-10 pb-14 md:pt-16 md:pb-20">
          <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-semibold tracking-wide text-[#059669] mb-3">
                Cryptographic Product Authentication Platform
              </p>
              <h1
                className="font-display font-extrabold tracking-tight text-[#1A202C] leading-[1.1]"
                style={{ fontSize: 'clamp(2.15rem, 3.8vw, 3.4rem)', textWrap: 'balance' }}
              >
                One Product. One Identity. Verified Trust.
              </h1>
              <p className="mt-5 text-base md:text-lg text-slate-600 leading-relaxed max-w-xl">
                Every physical product unit receives a cryptographically secure 256-bit identity at
                registration. When ordered, its SHA-256 hash binds atomically to the customer's
                order record for live QR verification upon delivery.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  to="/company/auth"
                  className="neu-btn-primary rounded-xl px-6 py-3.5 text-sm font-semibold inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
                >
                  <Building2 className="w-4 h-4" />
                  <span>Company Portal</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/customer/auth"
                  className="neu-btn rounded-xl px-6 py-3.5 text-sm font-semibold text-[#1A202C] inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-4 h-4 text-[#059669]" />
                  <span>Customer Portal</span>
                </Link>
                <PWAInstallButton />
              </div>

              <div className="mt-8 pt-6 border-t border-slate-300/60 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-600">
                <span>256-bit CSPRNG Tokens</span>
                <span aria-hidden="true">·</span>
                <span>SHA-256 Order Binding</span>
                <span aria-hidden="true">·</span>
                <span>AES-256-GCM Key Custody</span>
                <span aria-hidden="true">·</span>
                <span>Android Camera PWA</span>
              </div>
            </div>

            <div className="lg:col-span-6 flex">
              <div className="neu-card rounded-3xl p-3 w-full flex flex-col">
                <div className="rounded-2xl overflow-hidden flex-1 min-h-[260px] lg:min-h-[380px]">
                  <img
                    src="/src/assets/images/hero_trustmart_auth_1796226662372.jpg"
                    alt="Sealed physical product box with emerald verification seal beside precision hardware"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="px-3 pt-3 pb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-[#1A202C]">
                    Two Securely Linked Records
                  </span>
                  <span className="font-mono-tabular">
                    H_scanned = H_company = H_customer
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Mechanism Section */}
        <section id="mechanism" className="max-w-7xl mx-auto px-4 md:px-8 py-12">
          <div className="mb-8 max-w-2xl">
            <h2 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
              How Dual-Record Authentication Works
            </h2>
            <p className="mt-2 text-sm md:text-base text-slate-600">
              No blockchain latency or manual key sharing. TrustMart links manufacturer registration
              and customer order state through deterministic SHA-256 identity binding.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div className="neu-card rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 rounded-xl neu-inset flex items-center justify-center text-[#059669] mb-4">
                  <QrCode className="w-5 h-5" />
                </div>
                <p className="text-xs font-semibold text-[#059669]">01. Unit Registration</p>
                <h3 className="font-display text-lg font-bold text-[#1A202C] mt-1">
                  Unique Token & Seal
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Manufacturers register each physical unit. The server generates a 256-bit random
                  token T, stores SHA-256(T), and encrypts T with AES-256-GCM for label printing.
                </p>
              </div>
              <p className="mt-5 pt-3 border-t border-slate-300/50 text-xs font-mono-tabular text-slate-500">
                H_company = SHA256(T)
              </p>
            </div>

            <div className="neu-card rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 rounded-xl neu-inset flex items-center justify-center text-[#059669] mb-4">
                  <Lock className="w-5 h-5" />
                </div>
                <p className="text-xs font-semibold text-[#059669]">02. Order Allocation</p>
                <h3 className="font-display text-lg font-bold text-[#1A202C] mt-1">
                  Atomic Hash Assignment
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  When a customer orders, PostgreSQL locks one available unit atomically and copies
                  its expected verification hash directly onto the customer order item.
                </p>
              </div>
              <p className="mt-5 pt-3 border-t border-slate-300/50 text-xs font-mono-tabular text-slate-500">
                H_customer = H_company
              </p>
            </div>

            <div className="neu-card rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 rounded-xl neu-inset flex items-center justify-center text-[#059669] mb-4">
                  <ScanLine className="w-5 h-5" />
                </div>
                <p className="text-xs font-semibold text-[#059669]">03. Delivery Scan</p>
                <h3 className="font-display text-lg font-bold text-[#1A202C] mt-1">
                  Constant-Time Verification
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  After confirming delivery, the customer scans the package QR on Android. The
                  server verifies ownership, eligibility, and SHA-256 equality using timingSafeEqual.
                </p>
              </div>
              <p className="mt-5 pt-3 border-t border-slate-300/50 text-xs font-mono-tabular text-slate-500">
                SHA256(T_scanned) == H_customer
              </p>
            </div>
          </div>
        </section>

        {/* Architecture & Security */}
        <section id="architecture" className="max-w-7xl mx-auto px-4 md:px-8 py-10">
          <div className="neu-card rounded-3xl p-6 md:p-10 grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7">
              <h2 className="font-display text-2xl font-bold text-[#1A202C]">
                Transparent Cryptographic Scope
              </h2>
              <p className="mt-3 text-sm md:text-base text-slate-600 leading-relaxed">
                TrustMart verifies that the physical QR identity attached to a delivered package
                matches the exact manufacturer unit allocated to the customer's authenticated order.
                Companies registered in this prototype are self-registered demo manufacturers, and
                static QR labels remain subject to physical copying limitations.
              </p>
            </div>
            <div className="lg:col-span-5 space-y-3">
              <div className="neu-inset rounded-xl px-4 py-3 flex items-center gap-3 text-sm">
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
                <span>Raw tokens are never exposed in public APIs or logs</span>
              </div>
              <div className="neu-inset rounded-xl px-4 py-3 flex items-center gap-3 text-sm">
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
                <span>Duplicate scans return the original certificate safely</span>
              </div>
              <div className="neu-inset rounded-xl px-4 py-3 flex items-center gap-3 text-sm">
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
                <span>Role-isolated portals for manufacturers and buyers</span>
              </div>
            </div>
          </div>
        </section>

        {/* Live Catalogue Preview */}
        {featuredProducts.length > 0 && (
          <section id="catalogue" className="max-w-7xl mx-auto px-4 md:px-8 py-12">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div>
                <h2 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
                  Registered Demo Catalogue
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  Live products from PostgreSQL inventory ready for customer ordering and verification.
                </p>
              </div>
              <Link
                to="/customer/auth"
                className="neu-btn rounded-xl px-4 py-2.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-2 whitespace-nowrap"
              >
                <span>Explore & Order</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#059669]" />
              </Link>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {featuredProducts.map((product) => (
                <article
                  key={product.id}
                  className="neu-card rounded-2xl overflow-hidden flex flex-col"
                >
                  <div className="h-44 overflow-hidden bg-[#E3E6EB]">
                    <ProductImage
                      src={product.imageUrl}
                      alt={product.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <p className="text-xs text-slate-500">
                        <span>{product.category}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{product.brand}</span>
                      </p>
                      <h3 className="font-display font-bold text-base text-[#1A202C] mt-1 line-clamp-2">
                        {product.name}
                      </h3>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-300/50 flex items-center justify-between">
                      <span className="font-display font-bold text-base text-[#1A202C] tabular-nums">
                        {formatInr(product.price)}
                      </span>
                      <span className="text-xs font-medium text-[#059669] tabular-nums">
                        {product.availableStock} units available
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-300/60 py-8 px-4 md:px-8 mt-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#059669]" />
            <span className="font-semibold text-[#1A202C]">TrustMart</span>
            <span aria-hidden="true">·</span>
            <span>Cryptographic Product Authentication System</span>
          </div>
          <p>
            Companies registered in this prototype are self-registered demo manufacturers.
          </p>
        </div>
      </footer>
    </div>
  );
};
