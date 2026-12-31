import ContactPageView from "@/components/pages/ContactPageView";
import { getPageContent } from "@/lib/cms/loaders";

async function Contact() {
  const [contact, home, site] = await Promise.all([
    getPageContent("contact"),
    getPageContent("home"),
    getPageContent("site"),
  ]);

  return <ContactPageView content={contact} home={home} location={site.identity.location} />;
}

export default Contact;
