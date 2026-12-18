import re
from django.core.management.base import BaseCommand
from django.contrib.auth.models import User
from django.db.models import Q
from purchases.models import PurchaseRequest, Notification


KNOWN_DISPLAY_TO_USERNAME = {
    "mme el mansouri": "man@sefamar.ma",
    "chadi ismail": "chadi@sefamar.ma",
    "chadi": "chadi@sefamar.ma",
    "o. belkadi (commercial)": "obelkadi.man@sefamar.ma",
    "mme benelhassane": "g.benelhassane@sefamar.ma",
}

AUTO_VALIDATE_USERNAMES = {
    "man@sefamar.ma",
    "chadi@sefamar.ma",
    "g.benelhassane@sefamar.ma",
    "obelkadi.man@sefamar.ma",
}


def resolve_user_from_display_name(name):
    if not name:
        return None
    cleaned = name.strip()
    lower = cleaned.lower()

    if lower in KNOWN_DISPLAY_TO_USERNAME:
        u = User.objects.filter(username__iexact=KNOWN_DISPLAY_TO_USERNAME[lower]).first()
        if u:
            return u

    u = User.objects.filter(Q(username__iexact=cleaned) | Q(profile__full_name__iexact=cleaned)).first()
    if u:
        return u

    for candidate in User.objects.select_related("profile").all():
        full = f"{candidate.first_name} {candidate.last_name}".strip()
        if full and full.lower() == lower:
            return candidate
    return None


class Command(BaseCommand):
    help = "Restaure le nom du validateur d'origine pour les demandes dont validated_by a été écrasé par un compte Achats."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Affiche les corrections sans modifier la base de données.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        affected = PurchaseRequest.objects.filter(
            Q(validated_by__profile__role="purchasing") | Q(validated_by__username__iexact="achat@sefamar.ma")
        ).select_related("requester", "requester__profile", "validated_by")

        if not affected.exists():
            self.stdout.write(self.style.SUCCESS("Aucune demande avec validateur 'Achats' trouvée."))
            return

        restored_count = 0
        cleared_count = 0

        for pr in affected:
            req_username = (pr.requester.username or "").lower()
            is_accounting = req_username == "comptabilite@sefamar.ma" or "compta" in req_username

            # Chercher la notification de validation correspondante
            notifs = Notification.objects.filter(message__icontains=pr.order_number).order_by("created_at")
            recovered_validator = None

            for n in notifs:
                msg = n.message or ""
                m_auto = re.search(
                    rf"La demande {re.escape(pr.order_number)} de .+? a été validée automatiquement",
                    msg,
                )
                if m_auto:
                    recovered_validator = pr.requester
                    break

                m1 = re.search(
                    rf"La demande {re.escape(pr.order_number)} a été validée par (.+?) et est prête pour achat\.",
                    msg,
                )
                if m1:
                    recovered_validator = resolve_user_from_display_name(m1.group(1))
                    if recovered_validator:
                        break

                m2 = re.search(
                    rf"Votre demande {re.escape(pr.order_number)} a été validée par (.+?)\.",
                    msg,
                )
                if m2:
                    recovered_validator = resolve_user_from_display_name(m2.group(1))
                    if recovered_validator:
                        break

            # Si pas de notif, vérifier si le demandeur est auto-validateur
            if not recovered_validator:
                req_prof = getattr(pr.requester, "profile", None)
                if (req_prof and req_prof.auto_validate) or req_username in AUTO_VALIDATE_USERNAMES:
                    recovered_validator = pr.requester

            if recovered_validator and getattr(getattr(recovered_validator, "profile", None), "role", None) != "purchasing":
                self.stdout.write(
                    f"[RESTAURÉ] {pr.order_number}: {pr.validated_by.username} -> {recovered_validator.username}"
                )
                if not dry_run:
                    pr.validated_by = recovered_validator
                    pr.is_validated = True
                    pr.save(update_fields=["validated_by", "is_validated"])
                restored_count += 1
            else:
                label = "Feuille papier signée (Compta)" if is_accounting else "Non validée par un validateur"
                self.stdout.write(
                    f"[NETTOYÉ] {pr.order_number}: retrait de {pr.validated_by.username} ({label})"
                )
                if not dry_run:
                    pr.validated_by = None
                    pr.is_validated = False
                    pr.save(update_fields=["validated_by", "is_validated"])
                cleared_count += 1

        prefix = "[DRY-RUN] " if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{prefix}Terminé : {restored_count} demande(s) restaurée(s), {cleared_count} demande(s) nettoyée(s)."
            )
        )
