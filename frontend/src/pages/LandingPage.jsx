import React, { useCallback, useEffect, useState } from 'react';
import saasBillingService from '../services/saasBillingService.js';
import '../components/Landing/landing.css';
import LandingHeader from '../components/Landing/LandingHeader.jsx';
import LandingHero from '../components/Landing/LandingHero.jsx';
import CapabilitiesStrip from '../components/Landing/CapabilitiesStrip.jsx';
import InteractiveProductExperience from '../components/Landing/InteractiveProductExperience.jsx';
import BiometricSpotlight from '../components/Landing/BiometricSpotlight.jsx';
import MemberExperienceSection from '../components/Landing/MemberExperienceSection.jsx';
import OnboardingSteps from '../components/Landing/OnboardingSteps.jsx';
import PricingSection from '../components/Landing/PricingSection.jsx';
import SecuritySection from '../components/Landing/SecuritySection.jsx';
import LandingFAQ from '../components/Landing/LandingFAQ.jsx';
import FinalCTA from '../components/Landing/FinalCTA.jsx';
import LandingFooter from '../components/Landing/LandingFooter.jsx';

export default function LandingPage({ onNavigate }) {
  const [plans, setPlans] = useState([]);
  const [featureCatalog, setFeatureCatalog] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState('');
  const [interval, setInterval] = useState('MONTHLY');

  const go = useCallback(
    (path) => {
      if (path === '/') {
        if (window.location.pathname !== '/' && onNavigate) {
          onNavigate('/');
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (onNavigate) {
        onNavigate(path);
      } else {
        window.location.href = path;
      }
    },
    [onNavigate]
  );

  const scrollToSection = useCallback((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const loadPlans = useCallback(async () => {
    setLoadingPlans(true);
    setPlansError('');
    try {
      const data = await saasBillingService.getPublicPlans();
      setPlans(Array.isArray(data.plans) ? data.plans : []);
      setFeatureCatalog(Array.isArray(data.featureCatalog) ? data.featureCatalog : []);
    } catch (err) {
      setPlansError(err?.message || 'Unable to load subscription plans.');
    } finally {
      setLoadingPlans(false);
    }
  }, []);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  useEffect(() => {
    if (window.location.pathname === '/pricing') {
      const timer = setTimeout(() => scrollToSection('pricing'), 80);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [scrollToSection]);

  return (
    <div id="top" className="gymos-landing flex flex-col">
      <LandingHeader go={go} scrollToSection={scrollToSection} />
      <main className="flex-1">
        <LandingHero go={go} scrollToSection={scrollToSection} />
        <CapabilitiesStrip />
        <InteractiveProductExperience />
        <BiometricSpotlight />
        <MemberExperienceSection />
        <OnboardingSteps />
        <PricingSection
          plans={plans}
          featureCatalog={featureCatalog}
          loadingPlans={loadingPlans}
          plansError={plansError}
          interval={interval}
          setInterval={setInterval}
          onRetryPlans={loadPlans}
          go={go}
        />
        <SecuritySection />
        <LandingFAQ />
        <FinalCTA go={go} />
      </main>
      <LandingFooter go={go} scrollToSection={scrollToSection} />
    </div>
  );
}
