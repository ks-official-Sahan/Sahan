type NavLink = { label: string; href: string };

type NavItemProps = {
  item: NavLink;
  current: boolean;
  className?: string;
};

type NavBarProps = {
  title: string;
  menu: NavLink[];
  action: NavLink;
  pathname: string;
  opened: boolean;
  toggle: () => void;
};

type SideBarProps = {
  title: string;
  menu: NavLink[];
  action: NavLink;
  pathname: string;
  opened: boolean;
  close: () => void;
};
