import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlayerCard } from "./PlayerCard";
import { PlayerRatingsContext } from "./PlayerRatingsContext";

describe("PlayerCard", () => {
  it("associe la note à l’identifiant et reste non interactive dans un bouton parent", () => {
    const { container, rerender } = render(<PlayerRatingsContext value={{ member: 82, guest: 57 }}>
      <button><PlayerCard playerId="guest" name="Invité Paul" /></button>
    </PlayerRatingsContext>);
    expect(screen.getByRole("button")).toHaveTextContent("57Invité Paul");
    expect(container.querySelector("button button")).toBeNull();
    rerender(<PlayerRatingsContext value={{ guest: 64 }}><PlayerCard playerId="guest" name="Invité Paul" /></PlayerRatingsContext>);
    expect(screen.getByLabelText("Note globale : 64")).toHaveTextContent("64");
  });

  it("ne fabrique pas une note pour un joueur sans fiche", () => {
    render(<PlayerCard playerId="unknown" name="Joueur sans fiche" large />);
    expect(screen.getByLabelText("Note globale : indisponible")).toHaveTextContent("-");
  });
});
