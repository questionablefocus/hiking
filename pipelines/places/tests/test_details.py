"""What is kept about each place: name, website and the other useful tags."""


def test_the_website_comes_from_website_then_contact_website_then_url(osm, extract):
    osm.node(10, tourism="hostel", website="https://a.example", **{"contact:website": "https://b.example"})
    osm.node(11, tourism="hostel", url="https://c.example", **{"contact:website": "https://b.example"})
    osm.node(12, tourism="hostel", url="https://c.example")
    osm.node(13, tourism="hostel")

    places = extract()

    assert [places[f"osm:node:{n}"].website for n in (10, 11, 12, 13)] == [
        "https://a.example",
        "https://b.example",
        "https://c.example",
        None,
    ]


def test_useful_tags_are_kept_as_attributes_and_the_rest_dropped(osm, extract):
    osm.node(
        10,
        tourism="camp_site",
        name="Hill Farm",
        fee="yes",
        capacity="30",
        opening_hours="Apr-Oct",
        phone="+44 1234 567890",
        reservation="required",
        backcountry="no",
        website="https://hill-farm.example",
        source="survey",
        fixme="check",
    )

    campsite = extract()["osm:node:10"]

    assert campsite.name == "Hill Farm"
    assert campsite.attributes == {
        "fee": "yes",
        "capacity": "30",
        "opening_hours": "Apr-Oct",
        "phone": "+44 1234 567890",
        "reservation": "required",
        "backcountry": "no",
    }


def test_the_last_edit_time_is_kept(osm, extract):
    osm.node(10, amenity="pub")

    assert extract()["osm:node:10"].source_updated_at == "2026-01-01T00:00:00Z"
